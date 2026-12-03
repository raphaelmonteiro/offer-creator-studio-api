import type { SpotComposeIssueRule } from '../domain/spot-compose-issue';
import { SPOT_COMPOSE_ISSUE_RULES } from '../domain/spot-compose-issue-rules';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import { COMPOSE_IDS } from '../domain/spot-compose-descriptor.testutil';
import { saveBody, validateBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { USER } from './spot-compose-draft.testutil';
import { registerEachTest } from './spot-compose-probes.testutil';

/** O `client` que cada regra de pendência recebeu (a regra de teste lê o contexto carregado, como a 59 lerá `hasLogo`). */
const seenClients: Array<SpotComposeRuleContext['client']> = [];
const readClient: SpotComposeIssueRule = (input) => (seenClients.push(input.client), []);

const SEEN_CLIENT = { id: COMPOSE_IDS.client, hasLogo: true };

/** O mundo com o rascunho; o que as regras viram ao criá-lo não conta. */
async function drafted() {
  const world = await worldWithDraft();
  seenClients.length = 0;
  return world;
}

describe('SpotComposeClientContextLoader (D-31): o cliente que as regras recebem', () => {
  registerEachTest(SPOT_COMPOSE_ISSUE_RULES as SpotComposeIssueRule[], readClient);
  beforeEach(() => {
    seenClients.length = 0;
  });

  it('cliente com logo: { id, hasLogo: true } ao salvar, ao conferir e ao ler, e uma consulta por requisição', async () => {
    const { saver, service, queries, id, config } = await drafted();

    for (const call of [
      () => saver.save(USER, id, saveBody(), config),
      () => service.validate(USER, validateBody(), config),
      () => service.get(USER, id, config),
    ]) {
      queries.client = 0;
      await call();
      expect(queries.client).toBe(1);
    }

    expect(seenClients).toEqual([SEEN_CLIENT, SEEN_CLIENT, SEEN_CLIENT]);
  });

  it.each([
    ['nulo', null],
    ['vazio', ''],
    ['só com espaços', '   '],
  ])('cliente com logoUrl %s: { id, hasLogo: false }', async (_name, logoUrl) => {
    const world = await drafted();
    world.clients.set(COMPOSE_IDS.client, { id: COMPOSE_IDS.client, logoUrl });

    await world.service.get(USER, world.id, world.config);

    expect(seenClients).toEqual([{ id: COMPOSE_IDS.client, hasLogo: false }]);
  });

  it('sem clientId ou com o cliente apagado: client é null', async () => {
    const noClient = await drafted();
    noClient.row.document.clientId = null;
    const gone = await drafted();
    gone.clients.clear();

    await noClient.service.get(USER, noClient.id, noClient.config);
    await gone.service.get(USER, gone.id, gone.config);

    expect(seenClients).toEqual([null, null]);
  });
});
