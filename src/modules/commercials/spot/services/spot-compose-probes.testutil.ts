import { SPOT_COMPOSE_DOCUMENT_RULES } from '../domain/spot-compose-document-rules';
import { composeIssue, SpotComposeIssueRule } from '../domain/spot-compose-issue';
import { SPOT_COMPOSE_ISSUE_RULES } from '../domain/spot-compose-issue-rules';
import type { SpotComposeDocumentRule } from '../domain/spot-compose-rule-context';
import { SpotRuleError } from '../domain/spot-errors';
import type { SpotComposeContextLoader } from './spot-compose-tokens';

/** O campo que o carregador de teste põe no contexto (a 61 põe `character` do mesmo jeito). */
type WithProbe = { probe?: string };

/** O carregador de teste: devolve `{ probe }` no contexto das regras. */
export const probing = (probe: string): SpotComposeContextLoader => ({
  load: async () => ({ probe }) as never,
});

/**
 * Põe `entry` em `list` (`SPOT_COMPOSE_DOCUMENT_RULES` ou `SPOT_COMPOSE_ISSUE_RULES`) antes de cada teste do
 * `describe` que a chama e a tira depois, para a regra de teste não vazar para os outros arquivos.
 */
export function registerEachTest<T>(list: T[], entry: T): void {
  beforeEach(() => {
    list.push(entry);
  });
  afterEach(() => {
    list.splice(list.indexOf(entry), 1);
  });
}

/**
 * As duas regras que leem o campo do `probing`: a do descritor recusa com 422 `TEST_PROBE_RULE` quando ele é
 * `"recusa"`, e a de pendência devolve `TEST_PROBE_ISSUE` com ele de mensagem. `seen` guarda o que a regra do
 * descritor viu em cada chamada (zerado antes de cada teste).
 */
export function installComposeProbes(): { seen: unknown[] } {
  const seen: unknown[] = [];
  const probeRule: SpotComposeDocumentRule = (_document, ctx) => {
    seen.push((ctx as WithProbe).probe);
    if ((ctx as WithProbe).probe === 'recusa') {
      throw new SpotRuleError('TEST_PROBE_RULE', 'regra de teste', { probe: 'recusa' });
    }
  };
  const probeIssue: SpotComposeIssueRule = (input) =>
    (input as WithProbe).probe
      ? [composeIssue('TEST_PROBE_ISSUE', (input as WithProbe).probe, { field: 'probe' })]
      : [];
  beforeEach(() => {
    seen.length = 0;
  });
  registerEachTest(SPOT_COMPOSE_DOCUMENT_RULES as SpotComposeDocumentRule[], probeRule);
  registerEachTest(SPOT_COMPOSE_ISSUE_RULES as SpotComposeIssueRule[], probeIssue);
  return { seen };
}
