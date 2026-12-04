import { beatSpokenText } from './spot-beats';
import type { SpotDocument } from './spot-document';
import type { SpotOperation } from './spot-quote';
import { speechCostUsd, sttCostUsd } from './spot-quote';
import { ceilCent, usd6 } from './spot-usd';

/** O que a cotação do spot composto traz a mais, em US$ (as únicas contas em US$ da API do spot, só nesse modo). */
export interface SpotComposedQuoteUsd {
  /**
   * O valor da cotação em US$, para cima no centavo. Em `produce` é o valor final do vídeo (D-25): clipes das 2 tomadas e
   * inspeção, mais a fala e a conferência com a duração medida; nas outras operações é o valor da operação.
   */
  estimateUsd: number;
  /** A estimativa guardada no spot na criação do vídeo (`art.composed.estimate.usd`), que mede o mesmo que o valor final. */
  composedEstimateUsd: number;
}

export interface SpotComposedQuoteUsdInput {
  document: SpotDocument;
  operation: SpotOperation;
  /** `estimatedUsd` da cotação gravada (clipes e inspeção em `produce`). */
  quoteUsd: number;
  /** Duração medida da fala da versão (`compiled.totalMs`). */
  totalMs: number;
}

/** As letras que o personagem fala na versão: o texto dos beats, sem o léxico (a mesma conta da estimativa do rascunho). */
function spokenLettersOf(document: SpotDocument): number {
  return document.beats.reduce((sum, beat) => sum + beatSpokenText(beat).trim().length, 0);
}

/**
 * `estimateUsd` e `composedEstimateUsd` da resposta de `operations/quote` (change 62, tasks 1.10 e 1.15, D-17, D-25 e
 * C-13): só no spot composto; os outros modos seguem sem campo em US$ (objeto vazio). Em `produce` o valor final soma ao
 * `quoteUsd` a fala (`speechCostUsd`) e a conferência (`sttCostUsd`) com a `SpotConfig` de hoje, como a estimativa guardada.
 */
export function composedQuoteUsd(
  input: SpotComposedQuoteUsdInput,
): SpotComposedQuoteUsd | Record<string, never> {
  const { document, operation, quoteUsd, totalMs } = input;
  if (document.art.kind !== 'composed' || !document.art.composed) return {};
  const speechAndCheck =
    operation === 'produce' ? speechCostUsd(spokenLettersOf(document)) + sttCostUsd(totalMs) : 0;
  return {
    estimateUsd: ceilCent(usd6(quoteUsd + speechAndCheck)),
    composedEstimateUsd: document.art.composed.estimate.usd,
  };
}
