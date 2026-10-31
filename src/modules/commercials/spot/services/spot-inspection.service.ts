import { Injectable, Logger } from '@nestjs/common';
import {
  GEMINI_VISION_MODEL,
  GeminiImageProvider,
} from '../../../../shared/providers/gemini-image.provider';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import { parseSpotConfig } from '../domain/spot-engine-config';
import {
  CandidateInspection,
  inspectionFrom,
  InspectionVerdict,
  inspectMock,
  parseInspectionVerdict,
  SPOT_INSPECTION_PROMPT,
} from '../domain/spot-inspection';
import { SpotLedgerService } from './spot-ledger.service';

const isMock = () => (process.env.MC_KIT_PROVIDER || 'mock') === 'mock';

export interface InspectRequest {
  userId: string;
  mode: 'over_art' | 'full_frame';
  /** O que foi enviado ao motor (referência) e quadros do clipe conformado (PNG). */
  reference: Buffer;
  frames: Buffer[];
  links: {
    spotId: string;
    versionId: string;
    candidateId: string;
    executionId: string;
    attempt: number;
  };
}

/**
 * Inspeção de visão por tomada (Gemini, centavos, linha `vision` no ledger). Só sinaliza: provedor
 * fora do ar, JSON ilegível ou `MC_SPOT_INSPECTION=off` devolvem `unavailable` com a nota
 * "não foi possível conferir automaticamente"; a tomada segue para o gate humano.
 */
@Injectable()
export class SpotInspectionService {
  private readonly logger = new Logger(SpotInspectionService.name);

  constructor(
    private readonly gemini: GeminiImageProvider,
    private readonly ledger: SpotLedgerService,
  ) {}

  /** Só extrai quadros quando a visão vai de fato ser chamada (real e ligada). */
  needsFrames(): boolean {
    return parseSpotConfig().inspectionEnabled && !isMock();
  }

  async inspect(request: InspectRequest): Promise<CandidateInspection> {
    if (!parseSpotConfig().inspectionEnabled) return inspectionFrom(null, request.mode);
    if (isMock()) return inspectionFrom(this.mockVerdict(), request.mode);
    const usd = parseSpotConfig().visionUsdPerCall;
    const callId = await this.ledger.recordPaidCall({
      userId: request.userId,
      kind: 'vision',
      provider: 'gemini',
      model: GEMINI_VISION_MODEL,
      attempt: request.links.attempt,
      estimatedUsd: usd,
      meta: { purpose: 'candidate_inspection' },
      links: request.links,
    });
    try {
      const text = await this.gemini.describeImages({
        prompt: SPOT_INSPECTION_PROMPT,
        images: [request.reference, ...request.frames].filter((image) => image.length > 0),
        mimeType: 'image/png',
      });
      const verdict = parseInspectionVerdict(text);
      await this.ledger.settlePaidCall(callId, {
        result: 'ok',
        actualUsd: usd,
        costSource: 'tariff',
      });
      return inspectionFrom(verdict, request.mode);
    } catch (err) {
      this.logger.warn(`Inspeção da tomada indisponível: ${(err as Error).message}`);
      await this.ledger.settlePaidCall(callId, failureSettle(err));
      return inspectionFrom(null, request.mode);
    }
  }

  private mockVerdict(): InspectionVerdict | null {
    const scenario = inspectMock();
    if (scenario === 'down') return null;
    return { inventedText: scenario === 'text', inventedFace: scenario === 'face' };
  }
}
