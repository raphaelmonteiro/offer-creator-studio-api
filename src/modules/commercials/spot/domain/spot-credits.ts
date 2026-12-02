/**
 * Créditos do spot (design 9.2): 1 crédito = US$ 0,10 de custo de fornecedor, sem margem.
 * Em micro-dólares inteiros (sem erro de ponto flutuante); arredonda PARA CIMA uma vez por
 * operação; custo positivo nunca vira 0. `1,8181 → 19`, `0 → 0`, `0,1 → 1`, `0,100001 → 2`.
 */
export const USD_PER_CREDIT = 0.1;

export function ceilCredits(usd: number): number {
  const micro = Math.round(usd * 1e6);
  if (!(micro > 0)) return 0;
  return Math.max(1, Math.ceil(micro / 100_000));
}
