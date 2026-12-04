import type { SpotBackgroundStatus } from './spot-background-status';

/** O que a regra do limite lê de cada tentativa do rascunho. */
export interface SpotBackgroundAttempt {
  id: string;
  status: SpotBackgroundStatus;
}

/** Por que um pedido novo não pode sair, ou `null` quando pode. */
export type SpotBackgroundBlock =
  | { kind: 'busy'; generatingId: string }
  | { kind: 'limit'; max: number; count: number }
  | { kind: 'attempts'; max: number; attempts: number };

/** As imagens da peça (D-10): prontas mais a que está gerando; a falha não conta. */
export function backgroundCount(attempts: readonly SpotBackgroundAttempt[]): number {
  return attempts.filter((attempt) => attempt.status !== 'failed').length;
}

/**
 * A primeira recusa de um pedido novo, na ordem do contrato: outra geração em andamento (409), prontas mais em andamento
 * no máximo configurado (422) e tentativas, todas contadas, no teto de 2 × máximo (422, D-10). Pura: quem expira as
 * gerações presas é quem chama, antes.
 */
export function backgroundBlock(
  attempts: readonly SpotBackgroundAttempt[],
  max: number,
): SpotBackgroundBlock | null {
  const generating = attempts.find((attempt) => attempt.status === 'generating');
  if (generating) return { kind: 'busy', generatingId: generating.id };
  const count = backgroundCount(attempts);
  if (count >= max) return { kind: 'limit', max, count };
  if (attempts.length >= 2 * max)
    return { kind: 'attempts', max: 2 * max, attempts: attempts.length };
  return null;
}
