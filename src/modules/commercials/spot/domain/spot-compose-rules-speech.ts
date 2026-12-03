import type { SpotComposeDocumentRule } from './spot-compose-rule-context';
import { assertNoPriceInText } from './spot-script-guard';

/** Abertura e fechamento sem preço: o preço da fala vem dos cards (422 `SPOT_TEXT_HAS_PRICE`). */
export const speechPriceRule: SpotComposeDocumentRule = ({ speech }) => {
  assertNoPriceInText('opening', speech.opening.text);
  assertNoPriceInText('closing', speech.closing.text);
};
