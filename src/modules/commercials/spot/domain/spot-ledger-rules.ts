import type { ProviderCallResult, ProviderCostSource } from '../entities/mc-provider-call.entity';

/** Dados que o fim da chamada paga informa (design 9.1, passo 2). */
export interface SettleInput {
  result: Exclude<ProviderCallResult, 'pending'>;
  failureCode?: string | null;
  providerRequestId?: string | null;
  /** US$ real/calculado; omitido quando o fornecedor não informou. */
  actualUsd?: number | null;
  costSource?: ProviderCostSource;
  billableUnits?: number | null;
  billedSeconds?: number | null;
  meta?: Record<string, unknown> | null;
}

/** Valores finais gravados na linha do ledger. */
export interface SettledCost {
  actualUsd: number | null;
  costSource: ProviderCostSource;
  /** true = custo NÃO confirmado pelo fornecedor (aparece como "estimado"). */
  estimate: boolean;
}

/**
 * Regra do custo ao fechar a linha:
 * - `refused` (recusada antes de sair): custo 0, confirmado (não houve cobrança);
 * - `provider_reported` com valor: confirmado (Hedra `cost`);
 * - qualquer outro: estimado (fal por unidades, tarifa de TTS/STT/visão). Sem valor
 *   informado, `actualUsd` fica `null` e o admin lê a estimativa do submit.
 * Falha DEPOIS de cobrada mantém o custo: nada aqui zera `failed`/`timed_out`.
 */
export function settleCost(input: SettleInput): SettledCost {
  if (input.result === 'refused') return { actualUsd: 0, costSource: 'tariff', estimate: false };
  const costSource = input.costSource ?? 'tariff';
  const hasValue = input.actualUsd != null && Number.isFinite(input.actualUsd);
  return {
    actualUsd: hasValue ? (input.actualUsd as number) : null,
    costSource,
    estimate: !(costSource === 'provider_reported' && hasValue),
  };
}

/** Arredonda ao micro-dólar mais próximo (não para cima): evita erro de ponto flutuante em numeric(12,6). */
export function roundUsd(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
