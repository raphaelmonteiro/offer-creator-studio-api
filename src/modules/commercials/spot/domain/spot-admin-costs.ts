/** Linha do ledger com o spot e a versão (resultado do SQL de `SpotAdminCostsService`). */
export interface SpotCostRow {
  spotId: string;
  title: string | null;
  userId: string;
  tier: string;
  versionId: string | null;
  kind: string;
  provider: string;
  model: string;
  result: string;
  providerRequestId: string | null;
  estimatedUsd: number | string;
  actualUsd: number | string | null;
  costSource: string;
  estimate: boolean;
  billableUnits: number | string | null;
  candidateId: string | null;
}

export interface SpotCostVersionRow {
  id: string;
  spotId: string;
  version: number;
  ownCredits: number;
  rounds: number;
}

export interface SpotCostCall {
  kind: string;
  provider: string;
  model: string;
  result: string;
  providerRequestId: string | null;
  estimatedUsd: number;
  actualUsd: number | null;
  costSource: string;
  estimate: boolean;
  billableUnits: number | null;
  candidateId: string | null;
}

export interface SpotCostsReport {
  totals: { chargedUsd: number; estimatedUsd: number; calls: number; spots: number };
  bySpot: Array<{
    spotId: string;
    title: string | null;
    userId: string;
    tier: string;
    chargedUsd: number;
    estimatedUsd: number;
    byVersion: Array<{
      version: number;
      ownUsd: number;
      accumulatedUsd: number;
      ownCredits: number;
      rounds: number;
      calls: SpotCostCall[];
    }>;
  }>;
  byProvider: Array<{ provider: string; chargedUsd: number; estimatedUsd: number }>;
}

const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * "Cobrado" = linha com `estimate=false` e custo informado pelo fornecedor (Hedra `cost`) ou
 * recusada antes de sair (0); "estimado" = o resto (fal por unidades, TTS/STT/visão, `pending`,
 * `timed_out`): o real quando existe, senão a estimativa do submit.
 */
export function splitCost(row: Pick<SpotCostRow, 'estimate' | 'actualUsd' | 'estimatedUsd'>): {
  charged: number;
  estimated: number;
} {
  const value = row.actualUsd == null ? num(row.estimatedUsd) : num(row.actualUsd);
  return row.estimate ? { charged: 0, estimated: value } : { charged: value, estimated: 0 };
}

const callOf = (row: SpotCostRow): SpotCostCall => ({
  kind: row.kind,
  provider: row.provider,
  model: row.model,
  result: row.result,
  providerRequestId: row.providerRequestId,
  estimatedUsd: num(row.estimatedUsd),
  actualUsd: row.actualUsd == null ? null : num(row.actualUsd),
  costSource: row.costSource,
  estimate: row.estimate,
  billableUnits: row.billableUnits == null ? null : num(row.billableUnits),
  candidateId: row.candidateId,
});

type SpotReportEntry = SpotCostsReport['bySpot'][number];
type CostPair = { chargedUsd: number; estimatedUsd: number };

/** Acumuladores do relatório: um passe pelas linhas, depois a montagem por versão e o arredondamento. */
interface CostAccumulator {
  totals: { chargedUsd: number; estimatedUsd: number; calls: number; spots: number };
  providers: Map<string, CostPair>;
  spots: Map<string, SpotReportEntry>;
  /** spotId → versionId → chamadas. */
  byVersion: Map<string, Map<string, SpotCostCall[]>>;
  versionUsd: Map<string, number>;
}

/** Soma uma linha do ledger nos totais, no fornecedor, no spot e na versão dela. */
function accumulateRow(acc: CostAccumulator, row: SpotCostRow): void {
  const { charged, estimated } = splitCost(row);
  acc.totals.chargedUsd += charged;
  acc.totals.estimatedUsd += estimated;
  const provider = acc.providers.get(row.provider) ?? { chargedUsd: 0, estimatedUsd: 0 };
  provider.chargedUsd += charged;
  provider.estimatedUsd += estimated;
  acc.providers.set(row.provider, provider);
  const spot = acc.spots.get(row.spotId) ?? {
    spotId: row.spotId,
    title: row.title,
    userId: row.userId,
    tier: row.tier,
    chargedUsd: 0,
    estimatedUsd: 0,
    byVersion: [],
  };
  spot.chargedUsd += charged;
  spot.estimatedUsd += estimated;
  acc.spots.set(row.spotId, spot);
  const key = row.versionId ?? '';
  const perVersion = acc.byVersion.get(row.spotId) ?? new Map<string, SpotCostCall[]>();
  perVersion.set(key, [...(perVersion.get(key) ?? []), callOf(row)]);
  acc.byVersion.set(row.spotId, perVersion);
  acc.versionUsd.set(key, (acc.versionUsd.get(key) ?? 0) + charged + estimated);
}

/** Versões do spot em ordem, com o custo próprio e o acumulado 1..N; arredonda o total do spot. */
function fillVersions(
  acc: CostAccumulator,
  spot: SpotReportEntry,
  versions: SpotCostVersionRow[],
): void {
  const meta = versions
    .filter((v) => v.spotId === spot.spotId)
    .sort((a, b) => a.version - b.version);
  let accumulated = 0;
  spot.byVersion = meta.map((v) => {
    const own = acc.versionUsd.get(v.id) ?? 0;
    accumulated += own;
    return {
      version: v.version,
      ownUsd: round6(own),
      accumulatedUsd: round6(accumulated),
      ownCredits: v.ownCredits,
      rounds: v.rounds,
      calls: acc.byVersion.get(spot.spotId)?.get(v.id) ?? [],
    };
  });
  spot.chargedUsd = round6(spot.chargedUsd);
  spot.estimatedUsd = round6(spot.estimatedUsd);
}

/** Agregação PURA das linhas do ledger em totais, por spot/versão/chamada e por fornecedor. */
export function aggregateSpotCosts(
  rows: SpotCostRow[],
  versions: SpotCostVersionRow[],
): SpotCostsReport {
  const acc: CostAccumulator = {
    totals: { chargedUsd: 0, estimatedUsd: 0, calls: rows.length, spots: 0 },
    providers: new Map(),
    spots: new Map(),
    byVersion: new Map(),
    versionUsd: new Map(),
  };
  rows.forEach((row) => accumulateRow(acc, row));
  acc.totals.spots = acc.spots.size;
  acc.spots.forEach((spot) => fillVersions(acc, spot, versions));
  return {
    totals: {
      ...acc.totals,
      chargedUsd: round6(acc.totals.chargedUsd),
      estimatedUsd: round6(acc.totals.estimatedUsd),
    },
    bySpot: [...acc.spots.values()],
    byProvider: [...acc.providers.entries()].map(([provider, v]) => ({
      provider,
      chargedUsd: round6(v.chargedUsd),
      estimatedUsd: round6(v.estimatedUsd),
    })),
  };
}
