import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeDocumentRule } from './spot-compose-rule-context';
import { SpotRuleError } from './spot-errors';

/**
 * Fundos gerados por peça (422). Sem descritor salvo (`POST` e `validate`) qualquer excesso recusa; com ele, só o
 * descritor que traz id novo: quem já guarda mais que o limite (a configuração baixou) ainda salva sem acrescentar.
 */
export const backgroundsLimitRule: SpotComposeDocumentRule = (descriptor, { config, saved }) => {
  const [background] = composeBlocksOf(descriptor, 'background');
  const ids = background.ai.generatedIds;
  if (ids.length <= config.aiBackgroundsMax) return;
  const known = new Set(saved ? composeBlocksOf(saved, 'background')[0].ai.generatedIds : []);
  if (saved && ids.every((id) => known.has(id))) return;
  throw new SpotRuleError(
    'SPOT_COMPOSE_BACKGROUNDS_LIMIT',
    `A peça guarda no máximo ${config.aiBackgroundsMax} fundos gerados.`,
    { max: config.aiBackgroundsMax, count: ids.length },
  );
};
