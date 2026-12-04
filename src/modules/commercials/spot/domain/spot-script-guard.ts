import { SpotRuleError } from './spot-errors';

/**
 * Recusa de preço em texto livre (abertura/fechamento; design 7.4). Preço só entra pelo
 * catálogo, nos beats de oferta. Funções puras: devolvem o trecho que casou, ou null.
 */
/** "real", "reais" e "centavo(s)" sozinhos: bastam para recusar a abertura e o fechamento, mas não são valor. */
const MONEY_WORD = /\b(reais|real|centavos?)\b/i;

const PRICE_PATTERNS: readonly RegExp[] = [
  /R\$\s*\d[\d.,]*/i,
  /\b\d+[.,]\d{2}\b/,
  MONEY_WORD,
  /\b\d+\s*(reais|real|centavos?|pila|conto)s?\b/i,
];

/** Os mesmos padrões sem a palavra solta: só o que traz um número ("R$ 9,90", "9,90", "10 reais"). */
const VALUE_PATTERNS: readonly RegExp[] = PRICE_PATTERNS.filter(
  (pattern) => pattern !== MONEY_WORD,
);

function firstMatch(patterns: readonly RegExp[], text: string): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) return match[0];
  }
  return null;
}

/** O trecho de preço da abertura e do fechamento: vale também a palavra solta ("real", "reais", "centavos"). */
export function findPriceInText(text: string): string | null {
  return firstMatch(PRICE_PATTERNS, text);
}

/**
 * O trecho que traz um valor com número ("R$ 9,90", "9,90", "10 reais"), sem a palavra solta: a descrição do fundo
 * diz "mesa de madeira real" sem pedir preço (change 58, D-22). Os padrões são os de `findPriceInText`.
 */
export function findPriceValueInText(text: string): string | null {
  return firstMatch(VALUE_PATTERNS, text);
}

/** Abertura ou fechamento com preço: 422 `SPOT_TEXT_HAS_PRICE` (o preço só entra pelos cards ou pelo catálogo). */
export function assertNoPriceInText(field: 'opening' | 'closing', text: string): void {
  const match = findPriceInText(text);
  if (!match) return;
  throw new SpotRuleError(
    'SPOT_TEXT_HAS_PRICE',
    'O preço só pode vir do catálogo: tire o valor do texto da abertura/fechamento.',
    { field, match },
  );
}
