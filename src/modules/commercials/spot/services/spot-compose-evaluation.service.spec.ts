import { randomUUID } from 'crypto';
import { SPOT_COMPOSE_DOCUMENT_RULES } from '../domain/spot-compose-document-rules';
import { composeIssue, SpotComposeIssueRule } from '../domain/spot-compose-issue';
import { SPOT_COMPOSE_ISSUE_RULES } from '../domain/spot-compose-issue-rules';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeDocumentRule } from '../domain/spot-compose-rule-context';
import { COMPOSE_IDS, composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { SpotRuleError } from '../domain/spot-errors';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { composeWorld, createBody, httpFailure, USER } from './spot-compose-draft.testutil';
import {
  SPOT_COMPOSE_CONTEXT_LOADERS,
  SPOT_COMPOSE_DRAFT_AFTER_DELETE,
  SPOT_COMPOSE_REFERENCE_CHECKS,
} from './spot-compose-tokens';

const asDto = (body: ReturnType<typeof createBody>): CreateSpotComposeDraftDto =>
  ({ ...body, document: asDescriptorDto(body.document) }) as CreateSpotComposeDraftDto;

/** O campo que o carregador de teste põe no contexto (a 61 põe `character` do mesmo jeito). */
type WithProbe = { probe?: string };

describe('pontos de extensão do modo "Compor a peça" (D-24, D-31)', () => {
  it('os três tokens têm os nomes que as changes 58 a 62 usam', () => {
    expect([
      SPOT_COMPOSE_REFERENCE_CHECKS,
      SPOT_COMPOSE_CONTEXT_LOADERS,
      SPOT_COMPOSE_DRAFT_AFTER_DELETE,
    ]).toEqual([
      'SPOT_COMPOSE_REFERENCE_CHECKS',
      'SPOT_COMPOSE_CONTEXT_LOADERS',
      'SPOT_COMPOSE_DRAFT_AFTER_DELETE',
    ]);
  });

  describe('carregador de teste', () => {
    const rules = SPOT_COMPOSE_DOCUMENT_RULES as SpotComposeDocumentRule[];
    const issueRules = SPOT_COMPOSE_ISSUE_RULES as SpotComposeIssueRule[];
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
      rules.push(probeRule);
      issueRules.push(probeIssue);
    });
    afterEach(() => {
      rules.splice(rules.indexOf(probeRule), 1);
      issueRules.splice(issueRules.indexOf(probeIssue), 1);
    });

    const probing = (probe: string) => ({ load: async () => ({ probe }) as never });

    it('o campo do carregador chega à regra do descritor (422) no criar com document', async () => {
      const world = composeWorld({ loaders: [probing('recusa')] });

      const failure = await httpFailure(
        world.service.create(USER, asDto(createBody()), world.config),
      );

      expect(failure).toMatchObject({ status: 422, body: { code: 'TEST_PROBE_RULE' } });
      expect(world.drafts).toHaveLength(0);
    });

    it('o mesmo campo chega à regra de pendência, na criação e na leitura', async () => {
      const world = composeWorld({ loaders: [probing('olá')] });

      const { state } = await world.service.create(USER, asDto(createBody()), world.config);
      const reopened = await world.service.get(USER, state.draft.id, world.config);

      for (const result of [state, reopened]) {
        expect(result.issues).toEqual([
          expect.objectContaining({ code: 'TEST_PROBE_ISSUE', message: 'olá', field: 'probe' }),
        ]);
        expect(result.canCreate).toBe(false);
      }
      expect(seen).toEqual(['olá']);
    });

    it('sem o carregador de teste a regra não vê o campo e nenhuma pendência de teste sai', async () => {
      const world = composeWorld();

      const { state } = await world.service.create(USER, asDto(createBody()), world.config);

      expect(state.issues).toEqual([]);
      expect(seen).toEqual([undefined]);
    });
  });

  describe('checagem de referência de teste', () => {
    const missing: SpotComposeMissingRef = {
      kind: 'gallery_image',
      id: randomUUID(),
      blockId: COMPOSE_IDS.offers,
      elementId: COMPOSE_IDS.card(1),
      notFound: { code: 'TEST_REF_NOT_FOUND', message: 'referência de teste' },
    };
    const check = { check: async () => [missing] };

    it('a primeira que falta vira 404 com o código e o texto dela, e nada é criado', async () => {
      const world = composeWorld({ checks: [check] });

      const failure = await httpFailure(
        world.service.create(USER, asDto(createBody()), world.config),
      );

      expect(failure).toMatchObject({
        status: 404,
        body: { code: 'TEST_REF_NOT_FOUND', message: 'referência de teste' },
      });
      expect(world.drafts).toHaveLength(0);
    });

    it('na leitura a lista chega às regras de pendência como missingRefs, sem 404', async () => {
      const world = composeWorld();
      const { state } = await world.service.create(USER, asDto(createBody()), world.config);
      const received: SpotComposeMissingRef[][] = [];
      const spy: SpotComposeIssueRule = (input) => (received.push(input.missingRefs), []);
      (SPOT_COMPOSE_ISSUE_RULES as SpotComposeIssueRule[]).push(spy);
      const reading = composeWorld({ checks: [check] });
      reading.drafts.push(state.draft);
      try {
        await reading.service.get(USER, state.draft.id, reading.config);
      } finally {
        (SPOT_COMPOSE_ISSUE_RULES as SpotComposeIssueRule[]).splice(
          SPOT_COMPOSE_ISSUE_RULES.indexOf(spy),
          1,
        );
      }

      expect(received).toEqual([[missing]]);
    });
  });

  it('as regras do descritor (422) vêm antes das referências (404)', async () => {
    const world = composeWorld();
    world.images.clear();
    const body = createBody();
    composeBlock(body.document, 'offers').cards[0].price = '0';

    const failure = await httpFailure(world.service.create(USER, asDto(body), world.config));

    expect(failure).toMatchObject({ status: 422, body: { code: 'SPOT_OFFER_PRICE_UNREADABLE' } });
  });

  it('o cliente é consultado uma vez por requisição, e a checagem de referência lê o que o carregador trouxe', async () => {
    const world = composeWorld();
    world.queries.client = 0;
    await world.service.create(USER, asDto(createBody()), world.config);
    expect(world.queries.client).toBe(1);

    const gone = composeWorld();
    gone.clients.clear();
    const failure = await httpFailure(gone.service.create(USER, asDto(createBody()), gone.config));

    expect(failure).toMatchObject({
      status: 404,
      body: { code: 'CLIENT_NOT_FOUND', message: 'Cliente não encontrado.' },
    });
    expect(gone.queries.client).toBe(1);
  });
});
