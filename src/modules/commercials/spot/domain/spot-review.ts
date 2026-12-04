import { SpotRuleError } from './spot-errors';

/** Os três vetos do gate humano (design 7.3, rota 12). */
export const SPOT_VETOES = ['invented_text', 'wrong_spoken_price', 'invented_face'] as const;
export type SpotVeto = (typeof SPOT_VETOES)[number];

/** O que o gate precisa saber de uma tomada (campos da entidade, sem TypeORM). */
export interface ReviewCandidate {
  id: string;
  status: string;
  vetoes: string[];
  framing: Record<string, unknown> | null;
}

/** Escolhível = pronta, sem veto e com enquadramento aprovado. Mesma regra do `selectable` da API. */
export function isCandidateSelectable(row: ReviewCandidate): boolean {
  return row.status === 'ready' && row.vetoes.length === 0 && row.framing?.ok !== false;
}

/** Conjunto de vetos normalizado: sem repetição, na ordem canônica (PUT idempotente). */
export function normalizeVetoes(vetoes: readonly string[]): SpotVeto[] {
  return SPOT_VETOES.filter((veto) => vetoes.includes(veto));
}

/** Tomadas com pelo menos um veto: base da métrica `rerollRate` (recontada, nunca incrementada). */
export function countVetoed(rows: ReadonlyArray<Pick<ReviewCandidate, 'vetoes'>>): number {
  return rows.filter((row) => row.vetoes.length > 0).length;
}

/**
 * Estado do gate depois de uma mudança: nenhuma tomada escolhível em NENHUMA rodada = `rejected`
 * (única saída: gerar outro ou cancelar); alguma escolhível = `in_review`.
 */
export function reviewStatusFor(rows: ReviewCandidate[]): 'in_review' | 'rejected' {
  return rows.some(isCandidateSelectable) ? 'in_review' : 'rejected';
}

/** Recusa de `choose` (422): não pronta, vetada ou com enquadramento reprovado; nada é entregue cortado. */
export function assertChoosable(row: ReviewCandidate): void {
  if (row.status !== 'ready') {
    throw new SpotRuleError('SPOT_CANDIDATE_NOT_READY', 'Esta gravação ainda não está pronta.');
  }
  if (row.vetoes.length > 0) {
    throw new SpotRuleError(
      'SPOT_CANDIDATE_VETOED',
      'Esta gravação foi vetada. Escolha a outra ou peça outra gravação.',
    );
  }
  if (row.framing?.ok === false) {
    const leftover =
      row.framing.reason === 'CUTOUT_LEFTOVER' && typeof row.framing.message === 'string';
    throw new SpotRuleError(
      'SPOT_CLIP_CROPPED',
      leftover
        ? String(row.framing.message)
        : 'O personagem ficou cortado na janela. Escolha a outra gravação ou peça outra.',
      { reason: String(row.framing.reason ?? 'CROPPED_EDGE') },
    );
  }
}
