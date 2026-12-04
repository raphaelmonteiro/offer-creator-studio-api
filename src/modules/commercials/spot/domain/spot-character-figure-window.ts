import type { FigureBand } from './spot-character-figure';
import { cutSpanOf, isCutFraming } from './spot-character-fit';
import type { SpotComposeFraming } from './spot-compose-descriptor';

/**
 * Onde a figura aparece no retângulo do bloco (change 61, D-2, D-9, D-11): de `left` a `right`, as frações da largura da
 * figura que o retângulo cobre, e `shown`, a fração da altura. Meio corpo e busto mostram a figura só até a linha do
 * corte e sem as laterais vazias (a união das faixas); inteiro e cortado na borda, a figura toda. A regra 422 do rosto
 * e a cobertura pela silhueta leem a mesma conta, para nunca discordarem.
 */
export function figureWindowOf(
  bands: FigureBand[],
  framing: SpotComposeFraming,
  cutRatio: number | null,
): { left: number; right: number; shown: number } {
  const ratio = isCutFraming(framing) ? cutRatio : null;
  const [left, right] = (ratio !== null && cutSpanOf(bands, ratio)) || [0, 1];
  return { left, right, shown: ratio ?? 1 };
}
