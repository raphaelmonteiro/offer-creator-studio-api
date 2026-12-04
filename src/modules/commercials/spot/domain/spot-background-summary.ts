import type { SpotBackgroundStatus } from './spot-background-status';

/** O resumo das tentativas do rascunho que a lista devolve (D-15): o que a tela mostra de saldo e de custo, e a 62 lê. */
export interface SpotBackgroundSummary {
  /** Prontas mais a que está gerando: o "Imagens desta peça: N de M". */
  count: number;
  readyCount: number;
  max: number;
  /** `max − count`, nunca negativo. */
  remaining: number;
  /** Todas as tentativas, inclusive as que falharam (o teto de 2 × máximo conta estas). */
  attempts: number;
  unitUsd: number;
  /** `readyCount × unitUsd` em 2 casas: o "2 × US$ 0,13 = US$ 0,26" da 62 (estimativa; o real fica no ledger). */
  spentUsd: number;
  generating: boolean;
}

const roundCents = (value: number): number => Math.round(value * 100) / 100;

/** Resume as tentativas (já com a expiração aplicada) pelo máximo e pela estimativa por imagem da configuração. */
export function summarizeBackgrounds(
  rows: ReadonlyArray<{ status: SpotBackgroundStatus }>,
  config: { max: number; unitUsd: number },
): SpotBackgroundSummary {
  const readyCount = rows.filter((row) => row.status === 'ready').length;
  const generating = rows.some((row) => row.status === 'generating');
  const count = readyCount + rows.filter((row) => row.status === 'generating').length;
  return {
    count,
    readyCount,
    max: config.max,
    remaining: Math.max(0, config.max - count),
    attempts: rows.length,
    unitUsd: config.unitUsd,
    spentUsd: roundCents(readyCount * config.unitUsd),
    generating,
  };
}
