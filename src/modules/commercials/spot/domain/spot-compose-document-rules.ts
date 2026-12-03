import { backgroundsLimitRule } from './spot-compose-rules-background';
import { characterSizeRule, frameRule, logoSizeRule } from './spot-compose-rules-geometry';
import { offerNameRule, offerPriceRule, originalPriceRule } from './spot-compose-rules-offers';
import type {
  SpotComposeDocumentRule,
  SpotComposeDocumentRuleContext,
} from './spot-compose-rule-context';
import { speechPriceRule } from './spot-compose-rules-speech';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * Regras do descritor que recusam com 422 (ponto de extensão D-24). A ordem da lista é a ordem de execução, e as
 * changes 58 a 61 acrescentam as delas aqui, sem `if` novo no chamador.
 */
export const SPOT_COMPOSE_DOCUMENT_RULES: readonly SpotComposeDocumentRule[] = [
  backgroundsLimitRule,
  logoSizeRule,
  characterSizeRule,
  frameRule,
  offerPriceRule,
  offerNameRule,
  originalPriceRule,
  speechPriceRule,
];

/** Roda a lista na ordem e para na primeira violação (`SpotRuleError`). */
export function assertComposeRules(
  descriptor: SpotComposeDescriptor,
  ctx: SpotComposeDocumentRuleContext,
): void {
  for (const rule of SPOT_COMPOSE_DOCUMENT_RULES) rule(descriptor, ctx);
}
