import { Injectable, Logger } from '@nestjs/common';
import { GeminiImageProvider } from '../../../../shared/providers/gemini-image.provider';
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
import { isSpotVisionMock, trackSpotVisionCall } from './spot-vision-call';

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
    return parseSpotConfig().inspectionEnabled && !isSpotVisionMock();
  }

  async inspect(request: InspectRequest): Promise<CandidateInspection> {
    if (!parseSpotConfig().inspectionEnabled) return inspectionFrom(null, request.mode);
    if (isSpotVisionMock()) return inspectionFrom(this.mockVerdict(), request.mode);
    try {
      const text = await trackSpotVisionCall(this.gemini, this.ledger, {
        userId: request.userId,
        purpose: 'candidate_inspection',
        attempt: request.links.attempt,
        links: request.links,
        prompt: SPOT_INSPECTION_PROMPT,
        images: [request.reference, ...request.frames].filter((image) => image.length > 0),
      });
      return inspectionFrom(parseInspectionVerdict(text), request.mode);
    } catch (err) {
      this.logger.warn(`Inspeção da tomada indisponível: ${(err as Error).message}`);
      return inspectionFrom(null, request.mode);
    }
  }

  private mockVerdict(): InspectionVerdict | null {
    const scenario = inspectMock();
    if (scenario === 'down') return null;
    return { inventedText: scenario === 'text', inventedFace: scenario === 'face' };
  }
}
