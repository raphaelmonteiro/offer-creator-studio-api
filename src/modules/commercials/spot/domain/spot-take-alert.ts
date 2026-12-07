/** O que a conferência automática grava numa tomada pronta. */
export interface CheckedTake {
  inspection: Record<string, unknown> | null;
  framing: Record<string, unknown> | null;
}

/**
 * A tomada tem problema conhecido: texto ou rosto inventado (inspeção) ou personagem cortado (enquadramento). A inspeção
 * indisponível não conta: sem veredito, quem decide é quem assiste.
 */
export function takeHasAlert(take: CheckedTake): boolean {
  return take.inspection?.status === 'flagged' || take.framing?.ok === false;
}
