export type BibleRoundStatus = 'generating' | 'ready' | 'failed';
export type BibleCandidateStatus = 'pending' | 'ready' | 'failed';

export interface BibleRoundFacts {
  /** Candidatos da rodada, com o asset (null = ainda sem imagem). */
  candidates: Array<{ assetId: string | null }>;
  /** Evento terminal gravado pelo worker (`master_view_done`); null = a rodada ainda corre. */
  done: boolean;
  createdAt: Date;
  now: Date;
  /** Prazo do job: rodada sem evento terminal depois disso é tratada como falha (worker morto). */
  expireS: number;
}

/**
 * Estado derivado da rodada da vista mestre (não há coluna de status): sem evento terminal e dentro
 * do prazo = `generating`; terminal (ou vencida) com ao menos uma imagem = `ready`; sem nenhuma = `failed`.
 */
export function bibleRoundStatus(facts: BibleRoundFacts): BibleRoundStatus {
  const anyReady = facts.candidates.some((c) => c.assetId);
  const stale = facts.now.getTime() - facts.createdAt.getTime() > facts.expireS * 1000;
  if (!facts.done && !stale) return 'generating';
  return anyReady ? 'ready' : 'failed';
}

export function bibleCandidateStatus(
  candidate: { assetId: string | null },
  round: BibleRoundStatus,
): BibleCandidateStatus {
  if (candidate.assetId) return 'ready';
  return round === 'generating' ? 'pending' : 'failed';
}
