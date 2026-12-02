/**
 * Máquina de estados da versão do spot (design 5). Fonte única: a matriz abaixo; o service só
 * muda de estado por `assertSpotTransition` (CAS no banco: `UPDATE ... WHERE status = :from`).
 * `mc_spots.status` espelha o estado da versão corrente.
 */
export const SPOT_STATUSES = [
  'draft',
  'compiling',
  'compiled',
  'generating',
  'in_review',
  'rejected',
  'approved',
  'assembling',
  'finalized',
  'needs_attention',
  'canceled',
] as const;
export type SpotStatus = (typeof SPOT_STATUSES)[number];

export const SPOT_TRANSITIONS: Readonly<Record<SpotStatus, readonly SpotStatus[]>> = {
  draft: ['compiling', 'canceled'],
  compiling: ['compiled', 'needs_attention', 'canceled'],
  compiled: ['generating', 'draft', 'canceled'],
  generating: ['in_review', 'needs_attention', 'canceled'],
  // "gerar outro" também sai de `in_review` (design 7.5: o operador pede outra sem vetar)
  in_review: ['approved', 'rejected', 'generating', 'needs_attention', 'canceled'],
  // limpar um veto devolve a revisão (`in_review`) quando a tomada volta a ser escolhível
  rejected: ['generating', 'in_review', 'canceled'],
  approved: ['assembling', 'needs_attention', 'canceled'],
  assembling: ['finalized', 'needs_attention', 'canceled'],
  // saídas de `finalized`: "gerar outro" (rodadas novas) ou escolher OUTRA tomada (remonta a versão)
  finalized: ['generating', 'approved'],
  // retentativa re-enfileira a execução que falhou: volta ao estado de origem da execução
  needs_attention: ['compiling', 'generating', 'assembling', 'draft', 'canceled'],
  canceled: [],
};

export function canSpotTransition(from: SpotStatus, to: SpotStatus): boolean {
  return SPOT_TRANSITIONS[from].includes(to);
}

/** Estados em que `PATCH draft` e o preparo editam o documento. */
export const SPOT_EDITABLE_STATUSES: readonly SpotStatus[] = ['draft', 'compiled'];
