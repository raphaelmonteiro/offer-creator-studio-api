import {
  GEMINI_VISION_MODEL,
  GeminiImageProvider,
} from '../../../../shared/providers/gemini-image.provider';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { PaidCallLinks, SpotLedgerService } from './spot-ledger.service';

/** Visão do spot sem chamada paga: `MC_KIT_PROVIDER=mock` (padrão fora de produção). */
export const isSpotVisionMock = (): boolean => (process.env.MC_KIT_PROVIDER || 'mock') === 'mock';

export interface SpotVisionCall {
  userId: string;
  /** `meta.purpose` da linha `vision` do ledger. */
  purpose: string;
  attempt?: number;
  links: PaidCallLinks;
  prompt: string;
  images: Buffer[];
  /** Teto da chamada (a requisição ao Gemini não é cancelada, só deixa de ser esperada). */
  deadlineMs?: number;
}

/**
 * Envoltório único da visão paga do spot (R56): abre a linha `vision` do ledger com a estimativa
 * ANTES de sair, chama o Gemini e fecha a MESMA linha (`ok` com a tarifa ou `failureSettle`). Erro
 * da chamada propaga depois de fechar a linha; falha ao abrir a linha propaga sem gastar.
 */
export async function trackSpotVisionCall(
  gemini: GeminiImageProvider,
  ledger: SpotLedgerService,
  call: SpotVisionCall,
): Promise<string> {
  const usd = parseSpotConfig().visionUsdPerCall;
  const callId = await ledger.recordPaidCall({
    userId: call.userId,
    kind: 'vision',
    provider: 'gemini',
    model: GEMINI_VISION_MODEL,
    ...(call.attempt == null ? {} : { attempt: call.attempt }),
    estimatedUsd: usd,
    meta: { purpose: call.purpose },
    links: call.links,
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const request = gemini.describeImages({
      prompt: call.prompt,
      images: call.images,
      mimeType: 'image/png',
    });
    const deadline = call.deadlineMs
      ? new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`a chamada excedeu ${Math.round(call.deadlineMs! / 1000)} s`)),
            call.deadlineMs,
          );
        })
      : null;
    const text = await (deadline ? Promise.race([request, deadline]) : request);
    await ledger.settlePaidCall(callId, { result: 'ok', actualUsd: usd, costSource: 'tariff' });
    return text;
  } catch (err) {
    await ledger.settlePaidCall(callId, failureSettle(err));
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
