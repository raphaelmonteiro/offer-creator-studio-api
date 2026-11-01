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
import { failureSettle } from '../../services/mc-kit-image-ledger';
import {
  CoverageRegionSuggestion,
  parseCoverageDetect,
  SPOT_COVERAGE_DETECT_MOCK,
  SPOT_COVERAGE_DETECT_PROMPT,
} from '../domain/spot-coverage-detect';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { SPOT_EDITABLE_STATUSES } from '../domain/spot-state-machine';
import { SpotLedgerService } from './spot-ledger.service';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';

/** Teto da detecção inteira: o operador espera no request (design 15.1). */
const DETECT_TIMEOUT_MS = 45_000;
const ART_MAX_SIDE = 1536;

export interface CoverageDetectResult {
  regions: CoverageRegionSuggestion[];
  model: string;
  error?: string;
}

const isMock = () => (process.env.MC_KIT_PROVIDER || 'mock') === 'mock';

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
    if (!(SPOT_EDITABLE_STATUSES as readonly string[]).includes(version.status)) {
      throw new ConflictException({
        code: 'SPOT_INVALID_STATE',
        message: 'Este vídeo não pode mais ser editado nesta etapa.',
        details: { status: version.status, allowed: SPOT_EDITABLE_STATUSES },
      });
    }
    const model = isMock() ? 'mock' : GEMINI_VISION_MODEL;
    const document = migrateSpotDocument(version.document);
    if (document.art.kind !== 'upload') {
      return { regions: [], model, error: 'A cobertura desta arte já vem do layout.' };
    }
    if (isMock()) {
      if (coverageMock() === 'error')
        return { regions: [], model, error: 'visão indisponível (mock)' };
      return { regions: SPOT_COVERAGE_DETECT_MOCK.map((r) => ({ ...r })), model };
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
    const usd = parseSpotConfig().visionUsdPerCall;
    let callId: string | null = null;
    let timer: NodeJS.Timeout | undefined;
    try {
      const image = await this.readArt(args.assetId);
      callId = await this.ledger.recordPaidCall({
        userId: args.userId,
        kind: 'vision',
        provider: 'gemini',
        model: GEMINI_VISION_MODEL,
        estimatedUsd: usd,
        meta: { purpose: 'coverage_detect' },
        links: { spotId: args.spotId, versionId: args.versionId },
      });
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('a detecção excedeu 45 s')), DETECT_TIMEOUT_MS);
      });
      const text = await Promise.race([
        this.gemini.describeImages({
          prompt: SPOT_COVERAGE_DETECT_PROMPT,
          images: [image],
          mimeType: 'image/png',
        }),
        deadline,
      ]);
      const regions = parseCoverageDetect(text);
      await this.ledger.settlePaidCall(callId, {
        result: 'ok',
        actualUsd: usd,
        costSource: 'tariff',
      });
      if (!regions) return this.failed('resposta não interpretável');
      return { regions, model: GEMINI_VISION_MODEL };
    } catch (err) {
      const message = ((err as Error)?.message ?? 'erro desconhecido').slice(0, 200);
      this.logger.warn(`Detecção de cobertura indisponível (${message}).`);
      if (callId) await this.ledger.settlePaidCall(callId, failureSettle(err));
      return this.failed(message);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private failed(error: string): CoverageDetectResult {
    return { regions: [], model: GEMINI_VISION_MODEL, error };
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
