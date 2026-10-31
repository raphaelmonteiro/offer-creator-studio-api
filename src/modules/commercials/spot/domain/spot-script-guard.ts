/**
 * Recusa de preço em texto livre (abertura/fechamento; design 7.4). Preço só entra pelo
 * catálogo, nos beats de oferta. Função pura: devolve o trecho que casou, ou null.
 */
const PRICE_PATTERNS: readonly RegExp[] = [
  /R\$\s*\d[\d.,]*/i,
  /\b\d+[.,]\d{2}\b/,
  /\b(reais|real|centavos?)\b/i,
  /\b\d+\s*(reais|real|centavos?|pila|conto)s?\b/i,
];

export function findPriceInText(text: string): string | null {
  for (const pattern of PRICE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return match[0];
  }
  return null;
}
