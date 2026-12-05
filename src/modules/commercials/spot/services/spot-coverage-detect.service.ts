import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import {
  GEMINI_VISION_MODEL,
  GeminiImageProvider,
} from '../../../../shared/providers/gemini-image.provider';
import { McStorageService } from '../../services/mc-storage.service';
import {
  CoverageRegionSuggestion,
  parseCharacterBox,
  parseCoverageDetect,
  SPOT_COVERAGE_DETECT_MOCK,
  SPOT_COVERAGE_DETECT_PROMPT,
} from '../domain/spot-coverage-detect';
import { assertComposedRegionsFixed } from '../domain/spot-composed-operations';
import { SpotBox } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { spotErrorToHttp } from '../domain/spot-errors';
import { SPOT_EDITABLE_STATUSES } from '../domain/spot-state-machine';
import { SpotLedgerService } from './spot-ledger.service';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';
import { isSpotVisionMock, trackSpotVisionCall } from './spot-vision-call';

/** Teto da detecção inteira: o operador espera no request (design 15.1). */
const DETECT_TIMEOUT_MS = 45_000;
const ART_MAX_SIDE = 1536;

export interface CoverageDetectResult {
  regions: CoverageRegionSuggestion[];
  /** Caixa do personagem na arte (D53): `null` = sem personagem visível; ausente = não detectada. */
  characterBox?: SpotBox | null;
  model: string;
  error?: string;
}

/** Texto de `error` (R55): nunca a mensagem do fornecedor, que fica só no log. */
const UNAVAILABLE_MESSAGE =
  'A sugestão automática não está disponível agora. Marque as regiões à mão.';

/** `MC_SPOT_COVERAGE_MOCK=ok|error` (só com provedor falso): `error` simula visão fora do ar. */
export function coverageMock(env: NodeJS.ProcessEnv = process.env): 'ok' | 'error' {
  const raw = env.MC_SPOT_COVERAGE_MOCK?.trim().toLowerCase() || 'ok';
  if (raw !== 'ok' && raw !== 'error') {
    throw new Error(`MC_SPOT_COVERAGE_MOCK: valor inválido "${raw}" (aceitos: ok, error)`);
  }
  return raw;
}

/**
 * `POST spots/:id/coverage/detect` (design 7.3, rota 6): sugestão de regiões de texto, preço, foto e
 * logo da arte por visão (Gemini). Não grava o documento; falha da visão NUNCA vira erro HTTP
 * (`regions: []` + `error`). Cada chamada paga fica no ledger como `vision`. Sem visão paga
 * quando `MC_KIT_PROVIDER=mock`.
 */
@Injectable()
export class SpotCoverageDetectService {
  private readonly logger = new Logger(SpotCoverageDetectService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: McStorageService,
    private readonly gemini: GeminiImageProvider,
    private readonly ledger: SpotLedgerService,
  ) {}

  async detect(userId: string, spotId: string): Promise<CoverageDetectResult> {
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    const document = migrateSpotDocument(version.document);
    try {
      assertComposedRegionsFixed(document);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
    if (!(SPOT_EDITABLE_STATUSES as readonly string[]).includes(version.status)) {
      throw new ConflictException({
        code: 'SPOT_INVALID_STATE',
        message: 'Este vídeo não pode mais ser editado nesta etapa.',
        details: { status: version.status, allowed: SPOT_EDITABLE_STATUSES },
      });
    }
    const model = isSpotVisionMock() ? 'mock' : GEMINI_VISION_MODEL;
    if (document.art.kind === 'generated') {
      // peça montada: a cobertura nasce do layout, sem visão e sem custo (design 8)
      return { regions: [], model: '', error: 'ART_GENERATED' };
    }
    // arte do Chroma: a cobertura nasce do layout, sem visão (a peça composta nem chega aqui: 422 acima, D-18)
    if (document.art.kind === 'chroma') {
      return { regions: [], model, error: 'A cobertura desta arte já vem do layout.' };
    }
    if (isSpotVisionMock()) {
      if (coverageMock() === 'error') return { regions: [], model, error: UNAVAILABLE_MESSAGE };
      return {
        regions: SPOT_COVERAGE_DETECT_MOCK.map((r) => ({ ...r })),
        characterBox: null,
        model,
      };
    }
    return this.detectWithVision({
      userId,
      spotId,
      versionId: version.id,
      assetId: document.art.assetId,
    });
  }

  private async detectWithVision(args: {
    userId: string;
    spotId: string;
    versionId: string;
    assetId: string;
  }): Promise<CoverageDetectResult> {
    try {
      const image = await this.readArt(args.assetId);
      const text = await trackSpotVisionCall(this.gemini, this.ledger, {
        userId: args.userId,
        purpose: 'coverage_detect',
        links: { spotId: args.spotId, versionId: args.versionId },
        prompt: SPOT_COVERAGE_DETECT_PROMPT,
        images: [image],
        deadlineMs: DETECT_TIMEOUT_MS,
      });
      const regions = parseCoverageDetect(text);
      if (!regions) return this.failed('resposta não interpretável');
      const characterBox = parseCharacterBox(text);
      if (characterBox !== undefined) await this.saveCharacterBox(args.versionId, characterBox);
      return {
        regions,
        ...(characterBox === undefined ? {} : { characterBox }),
        model: GEMINI_VISION_MODEL,
      };
    } catch (err) {
      this.logger.warn(
        `Detecção de cobertura indisponível (${((err as Error)?.message ?? 'erro desconhecido').slice(0, 200)}).`,
      );
      return this.failed();
    }
  }

  /**
   * Grava a caixa ao lado das coberturas, só na versão editável (D53). Sem subir a revisão: não
   * muda o que o operador editou. Falha ao gravar nunca derruba a sugestão (a regra só não vale).
   */
  private async saveCharacterBox(versionId: string, box: SpotBox | null): Promise<void> {
    try {
      await this.dataSource.query(
        `UPDATE mc_spot_versions
            SET document = jsonb_set(document, '{coverage,characterBox}', $2::jsonb, true)
          WHERE id = $1 AND status IN ('draft', 'compiled')
            AND document -> 'coverage' IS NOT NULL`,
        [versionId, JSON.stringify(box)],
      );
    } catch (err) {
      this.logger.warn(
        `Caixa do personagem não gravada (${((err as Error)?.message ?? 'erro').slice(0, 200)}).`,
      );
    }
  }

  private failed(reason?: string): CoverageDetectResult {
    if (reason) this.logger.warn(`Detecção de cobertura sem regiões (${reason}).`);
    return { regions: [], model: GEMINI_VISION_MODEL, error: UNAVAILABLE_MESSAGE };
  }

  private async readArt(assetId: string): Promise<Buffer> {
    const asset = await this.dataSource.getRepository(AnimationAsset).findOneBy({ id: assetId });
    const data = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
    if (!data) throw new Error('arquivo da arte não encontrado');
    return sharp(data)
      .resize({
        width: ART_MAX_SIDE,
        height: ART_MAX_SIDE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png()
      .toBuffer();
  }
}
