import { Injectable, Logger } from '@nestjs/common';
import {
  GEMINI_VISION_MODEL,
  GeminiImageProvider,
} from '../../../../shared/providers/gemini-image.provider';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { SpotRuleError } from '../domain/spot-errors';
import {
  parseTextVision,
  SPOT_TEXT_VISION_PROMPT,
  TextVisionResult,
} from '../domain/spot-text-vision';
import { SpotLedgerService } from './spot-ledger.service';

const isMock = () => (process.env.MC_KIT_PROVIDER || 'mock') === 'mock';

/** `MC_SPOT_MODEL_FACING_MOCK=ok|text` (só com provedor falso). */
export function modelFacingMock(env: NodeJS.ProcessEnv = process.env): 'ok' | 'text' {
  const raw = env.MC_SPOT_MODEL_FACING_MOCK?.trim().toLowerCase() || 'ok';
  if (raw !== 'ok' && raw !== 'text') {
    throw new Error(`MC_SPOT_MODEL_FACING_MOCK: valor inválido "${raw}" (aceitos: ok, text)`);
  }
  return raw;
}

/**
 * Conferência de visão da imagem que o motor vai VER no `full_frame` (design 10.6): se há texto
 * legível, a entrada não é segura e nada vai ao motor (`SPOT_MODEL_FACING_HAS_TEXT`). Linha `vision`
 * no ledger por chamada. Visão fora do ar não bloqueia (a tomada passa pelo gate humano): devolve
 * `null` e o chamador anota "não foi possível conferir automaticamente".
 */
@Injectable()
export class SpotTextVisionService {
  private readonly logger = new Logger(SpotTextVisionService.name);

  constructor(
    private readonly gemini: GeminiImageProvider,
    private readonly ledger: SpotLedgerService,
  ) {}

  /** `true` = conferido sem texto; `null` = indisponível; texto legível lança 422. */
  async assertNoLegibleText(args: {
    image: Buffer;
    userId: string;
    links: { spotId: string; versionId: string };
  }): Promise<true | null> {
    if (isMock()) return this.fromResult(this.mockResult());
    const config = parseSpotConfig();
    const callId = await this.ledger.recordPaidCall({
      userId: args.userId,
      kind: 'vision',
      provider: 'gemini',
      model: GEMINI_VISION_MODEL,
      estimatedUsd: config.visionUsdPerCall,
      meta: { purpose: 'model_facing_text' },
      links: args.links,
    });
    let parsed: TextVisionResult | null;
    try {
      const text = await this.gemini.describeImages({
        prompt: SPOT_TEXT_VISION_PROMPT,
        images: [args.image],
        mimeType: 'image/png',
      });
      parsed = parseTextVision(text);
    } catch (err) {
      this.logger.warn(`Conferência de texto indisponível: ${(err as Error).message}`);
      await this.ledger.settlePaidCall(callId, failureSettle(err));
      return null;
    }
    await this.ledger.settlePaidCall(callId, {
      result: 'ok',
      actualUsd: config.visionUsdPerCall,
      costSource: 'tariff',
    });
    return this.fromResult(parsed);
  }

  private mockResult(): TextVisionResult {
    return modelFacingMock() === 'text'
      ? { hasText: true, boxes: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.1 }] }
      : { hasText: false, boxes: [] };
  }

  private fromResult(result: TextVisionResult | null): true | null {
    if (!result) return null;
    if (result.hasText) {
      throw new SpotRuleError(
        'SPOT_MODEL_FACING_HAS_TEXT',
        'A imagem enviada ao estúdio ainda mostra texto legível. Marque todo texto da arte como região coberta e tente de novo.',
        { boxes: result.boxes },
      );
    }
    return true;
  }
}
