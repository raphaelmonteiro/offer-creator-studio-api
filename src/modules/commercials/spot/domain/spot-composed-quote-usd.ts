import type { SpotDocument } from './spot-document';

/** O que a cotação do spot composto traz a mais, em US$ (as únicas contas em US$ da API do spot, só nesse modo). */
export interface SpotComposedQuoteUsd {
  /** O valor desta cotação em US$, para cima no centavo (o "≈ US$" do diálogo "Gravar as tomadas"). */
  estimateUsd: number;
  /** A estimativa guardada no spot na criação do vídeo (`art.composed.estimate.usd`), para a nota de diferença. */
  composedEstimateUsd: number;
}

const usd6 = (value: number) => Math.round(value * 1e6) / 1e6;
const ceilCent = (usd: number) => Math.ceil(usd6(usd) * 100 - 1e-9) / 100;

/**
 * `estimateUsd` e `composedEstimateUsd` da resposta de `operations/quote` (change 62, task 1.10, D-17 e C-13): só no spot
 * composto; os outros modos seguem sem campo em US$ (objeto vazio).
 */
export function composedQuoteUsd(
  document: SpotDocument,
  quoteUsd: number,
): SpotComposedQuoteUsd | Record<string, never> {
  if (document.art.kind !== 'composed' || !document.art.composed) return {};
  return {
    estimateUsd: ceilCent(quoteUsd),
    composedEstimateUsd: document.art.composed.estimate.usd,
  };
}
