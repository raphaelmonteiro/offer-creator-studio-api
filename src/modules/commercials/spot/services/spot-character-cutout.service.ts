import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { assertBorder, keyBackground, RawImage, readRaw } from '../../services/mc-body-tile-image';
import { McStorageService } from '../../services/mc-storage.service';
import { analyzeFigure, SPOT_CHARACTER_OPAQUE_ALPHA } from '../domain/spot-character-figure';
import type { SpotCharacterFigure } from '../domain/spot-character-figure';
import { characterCutoutFailed } from '../domain/spot-character-cutout-failed';
import { AlphaMask, alphaMaskOf } from '../domain/spot-character-mask';
import { SpotRuleError } from '../domain/spot-errors';
import {
  cutoutCacheKey,
  cutoutPngUrl,
  readCutoutCache,
  SpotCutoutCacheEntry,
  writeCutoutCache,
} from './spot-character-cutout-cache';
import { characterCutoutView, SpotCharacterCutoutView } from './spot-character-cutout-view';
import { BIBLE_NOT_FOUND_ERROR, bibleNotApproved, findOwnedBible } from './spot-lookup';

/** Menor retângulo que contém a figura (alfa > 16); `null` quando não sobra nada. */
export function figureBounds(raw: RawImage): sharp.Region | null {
  let minX = raw.width;
  let minY = raw.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < raw.height; y += 1) {
    for (let x = 0; x < raw.width; x += 1) {
      if (raw.data[(y * raw.width + x) * 4 + 3] <= SPOT_CHARACTER_OPAQUE_ALPHA) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return null;
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** O recorte deu certo: o PNG em cache (`hash` e `url`) e as medidas da figura. */
export interface SpotCharacterCutoutReady {
  ok: true;
  hash: string;
  url: string;
  figure: SpotCharacterFigure;
}

/** O recorte foi recusado (`reason` é o motivo de `details` do 422). */
export interface SpotCharacterCutoutRefused {
  ok: false;
  reason: string;
}

/** O recorte de um kit e versão. */
export type SpotCharacterCutout = SpotCharacterCutoutReady | SpotCharacterCutoutRefused;

/** Estreita o recorte: o projeto compila sem `strictNullChecks`, e sem ele o `ok` não discrimina a união. */
export function isCutoutReady(cutout: SpotCharacterCutout): cutout is SpotCharacterCutoutReady {
  return cutout.ok;
}

/** Quantas figuras decodificadas (alfa, 1 byte por pixel) ficam na memória para as regras de cobertura. */
const MASKS_KEPT = 8;

/**
 * Corpo do personagem com alfa para o `composite` (D63): a vista mestre da Bíblia (corpo inteiro
 * sobre fundo liso, 6) tem o fundo chaveado pelos utilitários do tile de corpo (`assertBorder` +
 * `keyBackground`, sharp, custo zero) e é cortada rente à figura. Fundo que não é liso →
 * `SPOT_CHARACTER_CUTOUT_FAILED` (era `BODY_TILE_BORDER_NOT_UNIFORM`); nunca improvisa.
 *
 * Para o modo "Compor a peça" (change 61, D-12), `resolve` guarda em disco, por vista mestre e versão do algoritmo, o
 * PNG e as medidas da figura (ou a recusa), e `preview` serve a rota da prévia.
 */
@Injectable()
export class SpotCharacterCutoutService {
  private readonly inFlight = new Map<string, Promise<SpotCharacterCutout>>();
  private readonly masks = new Map<string, AlphaMask>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: McStorageService,
  ) {}

  async build(masterViewAssetId: string): Promise<Buffer> {
    return this.cutFigure(masterViewAssetId);
  }

  /**
   * A prévia do kit e da versão da ficha (`approved` ou `superseded`, D-30). Kit de outro usuário ou versão que não
   * existe: 404 `BIBLE_NOT_FOUND`; rascunho: 422 `BIBLE_NOT_APPROVED`; vista mestre que não recorta limpo: 422
   * `SPOT_CHARACTER_CUTOUT_FAILED`, também na segunda chamada (a falha fica em cache).
   */
  async preview(
    userId: string,
    kitId: string,
    bibleVersion: number,
  ): Promise<SpotCharacterCutoutView> {
    const bible = await findOwnedBible(this.dataSource, userId, kitId, bibleVersion);
    if (!bible) throw new NotFoundException({ ...BIBLE_NOT_FOUND_ERROR });
    if (bible.status === 'draft') throw bibleNotApproved(kitId);
    const cutout = await this.resolve(bible.masterViewAssetId);
    if (!isCutoutReady(cutout)) throw characterCutoutFailed(cutout.reason);
    return characterCutoutView(kitId, bible.version, cutout.url, cutout.figure);
  }

  /**
   * O recorte da vista mestre, do cache ou rodado agora (sem custo). Recusa do recorte não lança: volta `ok: false`.
   * Sem vista mestre (ou sem o arquivo dela) volta `NO_MASTER_VIEW`, sem ir para o cache. Duas chamadas ao mesmo tempo
   * neste processo dividem o mesmo trabalho.
   */
  resolve(masterViewAssetId: string | null): Promise<SpotCharacterCutout> {
    if (!masterViewAssetId) return Promise.resolve({ ok: false, reason: 'NO_MASTER_VIEW' });
    const hash = cutoutCacheKey(masterViewAssetId);
    let pending = this.inFlight.get(hash);
    if (!pending) {
      pending = this.compute(masterViewAssetId, hash);
      this.inFlight.set(hash, pending);
      const done = () => this.inFlight.delete(hash);
      pending.then(done, done);
    }
    return pending;
  }

  /** O alfa da figura de um recorte que deu certo, para as regras que olham a silhueta (cobertura). */
  async maskOf(cutout: SpotCharacterCutoutReady): Promise<AlphaMask> {
    const kept = this.masks.get(cutout.hash);
    if (kept) return kept;
    const png = await this.storage.readUploadsFile(cutout.url);
    if (!png) throw new Error(`PNG do recorte ${cutout.hash} não está no cache.`);
    return this.remember(cutout.hash, alphaMaskOf(await readRaw(png)));
  }

  private async compute(masterViewAssetId: string, hash: string): Promise<SpotCharacterCutout> {
    const cached = await readCutoutCache(this.storage, hash);
    if (cached) return this.fromCache(cached, hash);
    try {
      const png = await this.cutFigure(masterViewAssetId);
      const mask = alphaMaskOf(await readRaw(png));
      const figure = analyzeFigure(mask);
      await writeCutoutCache(this.storage, hash, { failed: false, figure }, png);
      this.remember(hash, mask);
      return { ok: true, hash, url: cutoutPngUrl(hash), figure };
    } catch (err) {
      if (err instanceof TerminalProviderError) return { ok: false, reason: 'NO_MASTER_VIEW' };
      if (!(err instanceof SpotRuleError)) throw err;
      const reason = String(err.details?.reason);
      await writeCutoutCache(this.storage, hash, { failed: true, reason });
      return { ok: false, reason };
    }
  }

  private fromCache(entry: SpotCutoutCacheEntry, hash: string): SpotCharacterCutout {
    return 'figure' in entry
      ? { ok: true, hash, url: cutoutPngUrl(hash), figure: entry.figure }
      : { ok: false, reason: entry.reason };
  }

  private remember(hash: string, mask: AlphaMask): AlphaMask {
    if (this.masks.size >= MASKS_KEPT) this.masks.delete(this.masks.keys().next().value);
    this.masks.set(hash, mask);
    return mask;
  }

  /** A figura recortada rente, em PNG: o fundo da vista mestre vira transparente. */
  private async cutFigure(masterViewAssetId: string): Promise<Buffer> {
    const asset = await this.dataSource
      .getRepository(AnimationAsset)
      .findOneBy({ id: masterViewAssetId });
    const source = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
    if (!source) {
      throw new TerminalProviderError(
        'Arquivo da vista mestre do spot não encontrado',
        'missing_input_asset',
      );
    }
    const raw = await readRaw(source);
    const uniformity = await assertBorder(raw).catch((err: { response?: { code?: string } }) => {
      throw characterCutoutFailed(err.response?.code ?? 'BORDER_CHECK_FAILED');
    });
    keyBackground(raw, uniformity);
    const bounds = figureBounds(raw);
    if (!bounds) throw characterCutoutFailed('NO_FIGURE');
    return sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } })
      .extract(bounds)
      .png()
      .toBuffer();
  }
}
