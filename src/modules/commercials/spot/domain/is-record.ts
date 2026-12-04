/** O valor é um objeto simples (nem `null` nem lista): o que o corpo de um pedido ou os parâmetros de uma operação têm de ser. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
