import { Logger } from '@nestjs/common';
import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
} from '../../../shared/providers/provider-errors';
import { CharacterImageResult } from '../domain/mc-character-image';
import {
  findModelPrice,
  geminiUsage,
  kitProviderCost,
  mcModelPrices,
  McKitCostCall,
} from '../domain/mc-kit-costs';
import { resolveImageUsage } from '../domain/mc-character-image';
import { SettleInput } from '../spot/domain/spot-ledger-rules';
import { SpotLedgerService } from '../spot/services/spot-ledger.service';

const logger = new Logger('KitImageLedger');

export interface KitImageCallInfo {
  kit: { id: string; userId: string };
  /** Só nas imagens da Bíblia (vista mestre). */
  bibleVersionId?: string | null;
  vendor: 'gemini' | 'fal';
  /** Modelo pedido (a tarifa do submit); o efetivo vem na resposta. */
  model: string;
  /** Chamada do kit (`reference`, `candidate`, `mouth_variant`, `master_view`). */
  call: McKitCostCall;
}

/** Falha → linha final: saldo/chave = recusada (sem cobrança), prazo = `timed_out`, resto = `failed`. */
export function failureSettle(err: unknown): SettleInput {
  const code = err instanceof TerminalProviderError ? err.code : 'provider_unknown';
  const refused = code === PROVIDER_QUOTA_CODE || code === PROVIDER_AUTH_CODE;
  return {
    result: refused ? 'refused' : code === 'provider_timeout' ? 'timed_out' : 'failed',
    failureCode: code,
  };
}

/**
 * Registra no ledger (`mc_provider_calls`, kind `image`) a chamada paga de imagem do personagem
 * (referências, candidatos do kit e vista mestre da Bíblia): abre a linha `pending` com a
 * estimativa da tarifa ANTES de sair, e fecha a MESMA linha com o resultado. O custo do kit
 * (`provider_cost` + `providerCostUsd`) continua gravado pelos processors, como antes: aqui
 * não há segunda soma.  O `ledger` é obrigatório: não existe caminho de chamada paga sem linha (R11 da revisão). Falha ao FECHAR a
 * linha nunca derruba a geração já paga; falha ao ABRIR propaga (nada é gasto sem registro).
 */
export async function trackKitImageCall<T extends CharacterImageResult>(
  ledger: SpotLedgerService,
  info: KitImageCallInfo,
  run: () => Promise<T>,
): Promise<T> {
  const rate = findModelPrice(info.model, mcModelPrices());
  const callId = await ledger.recordPaidCall({
    userId: info.kit.userId,
    kind: 'image',
    provider: info.vendor,
    model: info.model,
    estimatedUsd: rate?.usdPerImage ?? 0,
    meta: { call: info.call },
    links: { kitId: info.kit.id, bibleVersionId: info.bibleVersionId ?? null },
  });
  let generated: T;
  try {
    generated = await run();
  } catch (err) {
    await settleQuietly(ledger, callId, failureSettle(err));
    throw err;
  }
  const cost = kitProviderCost({
    call: info.call,
    provider: info.vendor,
    model: generated.model,
    usage: resolveImageUsage(generated, geminiUsage),
  });
  await settleQuietly(ledger, callId, {
    result: 'ok',
    providerRequestId: generated.requestId ?? null,
    actualUsd: cost.costUsd,
    // o US$ vem da tarifa (MC_KIT_PRICES × 1 imagem); as unidades do fal só ficam registradas (R13)
    costSource: 'estimated_rate',
    billableUnits: generated.billableUnits ?? null,
    meta: { effectiveModel: generated.model },
  });
  return generated;
}

/** Fecha a linha do ledger sem derrubar a geração já paga: a falha de fechar só vai para o log (L-18, reuso do spot). */
export async function settleQuietly(
  ledger: SpotLedgerService,
  callId: string,
  settle: SettleInput,
): Promise<void> {
  try {
    await ledger.settlePaidCall(callId, settle);
  } catch (err) {
    logger.error(`Ledger: linha ${callId} não fechada (${(err as Error).message})`);
  }
}
