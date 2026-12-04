import { SPOT_COMPOSE_DOCUMENT_RULES } from '../domain/spot-compose-document-rules';
import { composeIssue, SpotComposeIssueRule } from '../domain/spot-compose-issue';
import { SPOT_COMPOSE_ISSUE_RULES } from '../domain/spot-compose-issue-rules';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDocumentRule } from '../domain/spot-compose-rule-context';
import { SpotRuleError } from '../domain/spot-errors';
import { saveBody, validateBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { composeWorld, httpFailure, USER } from './spot-compose-draft.testutil';
import { installComposeProbes, probing, registerEachTest } from './spot-compose-probes.testutil';
import { TEST_MISSING_REF, TEST_REF_CHECK } from './spot-compose-test-ref.testutil';

const toBust = (d: SpotComposeDescriptor) => {
  const character = composeBlock(d, 'character');
  character.framing = 'bust';
  character.cut = { ratio: 0.44, touches: null };
};

/**
 * Os pontos de extensão (D-24, D-31) no salvamento (`PUT`) e no `POST /validate`: criar e ler já estão em
 * `spot-compose-evaluation.service.spec.ts`. Cada caso falha se o caminho deixa de chamar `assertValid`.
 */
describe('pontos de extensão do modo "Compor a peça": salvar e validate', () => {
  describe('carregador de teste', () => {
    const { seen } = installComposeProbes();

    /** O mundo com o rascunho e o carregador de teste; o que as regras viram ao criar o rascunho não conta. */
    const drafted = async (probe: string) => {
      const world = await worldWithDraft(1, { loaders: [probing(probe)] });
      seen.length = 0;
      return world;
    };

    it('salvar: o campo chega à regra do descritor (422) e o rascunho fica como estava', async () => {
      const { saver, row, id, config } = await drafted('recusa');
      const before = JSON.stringify(row);

      const failure = await httpFailure(saver.save(USER, id, saveBody(), config));

      expect(failure).toMatchObject({ status: 422, body: { code: 'TEST_PROBE_RULE' } });
      expect(JSON.stringify(row)).toBe(before);
    });

    it('validate: o campo chega à regra do descritor (422)', async () => {
      const world = composeWorld({ loaders: [probing('recusa')] });

      const failure = await httpFailure(world.service.validate(USER, validateBody(), world.config));

      expect(failure).toMatchObject({ status: 422, body: { code: 'TEST_PROBE_RULE' } });
    });

    it('salvar: a regra de pendência recebe o campo, a pendência sai no estado devolvido e o rascunho grava', async () => {
      const { saver, row, id, config } = await drafted('olá');

      const result = await saver.save(USER, id, saveBody(), config);

      expect(result.issues).toEqual([
        expect.objectContaining({ code: 'TEST_PROBE_ISSUE', message: 'olá', field: 'probe' }),
      ]);
      expect(result.canCreate).toBe(false);
      expect(seen).toEqual(['olá']);
      expect(row.revision).toBe(2);
    });

    it('validate: a regra de pendência recebe o campo, a pendência sai e nada é gravado', async () => {
      const world = composeWorld({ loaders: [probing('olá')] });

      const result = await world.service.validate(USER, validateBody(), world.config);

      expect(result.issues).toEqual([
        expect.objectContaining({ code: 'TEST_PROBE_ISSUE', message: 'olá', field: 'probe' }),
      ]);
      expect(result.canCreate).toBe(false);
      expect(seen).toEqual(['olá']);
      expect(world.drafts).toHaveLength(0);
    });
  });

  describe('checagem de referência de teste', () => {
    const notFound = {
      status: 404,
      body: {
        code: 'TEST_REF_NOT_FOUND',
        message: 'referência de teste',
        details: {
          galleryImageId: TEST_MISSING_REF.id,
          blockId: TEST_MISSING_REF.blockId,
          elementId: TEST_MISSING_REF.elementId,
        },
      },
    };

    it('salvar: 404 com o código e o texto dela, sem gravar (revisão e descritor iguais)', async () => {
      const { saver, row, id, config } = await worldWithDraft(1, { checks: [TEST_REF_CHECK] });
      const before = JSON.stringify(row);

      const failure = await httpFailure(saver.save(USER, id, saveBody(), config));

      expect(failure).toMatchObject(notFound);
      expect(JSON.stringify(row)).toBe(before);
    });

    it('validate: 404 com o código e o texto dela', async () => {
      const world = composeWorld({ checks: [TEST_REF_CHECK] });

      const failure = await httpFailure(world.service.validate(USER, validateBody(), world.config));

      expect(failure).toMatchObject(notFound);
    });
  });

  it('validate: a forma inválida é 400 SPOT_COMPOSE_DOCUMENT_INVALID, como no salvamento, e nada é gravado', async () => {
    const world = composeWorld();

    const failure = await httpFailure(
      world.service.validate(
        USER,
        validateBody((d) => (d.blocks[0].visible = false)),
        world.config,
      ),
    );

    expect(failure).toMatchObject({
      status: 400,
      body: { code: 'SPOT_COMPOSE_DOCUMENT_INVALID', details: { path: 'blocks[0].visible' } },
    });
    expect(world.drafts).toHaveLength(0);
  });

  describe('regra do descritor de teste (422 para framing "bust")', () => {
    const bustRule: SpotComposeDocumentRule = (document) => {
      if (composeBlock(document, 'character').framing === 'bust') {
        throw new SpotRuleError('TEST_BUST_RULE', 'regra de teste do enquadramento');
      }
    };
    registerEachTest(SPOT_COMPOSE_DOCUMENT_RULES as SpotComposeDocumentRule[], bustRule);

    it('salvar com "bust": 422 sem gravar; com "full" grava', async () => {
      const { saver, row, id, config } = await worldWithDraft();
      const before = JSON.stringify(row);

      const failure = await httpFailure(saver.save(USER, id, saveBody({}, toBust), config));
      expect(failure).toMatchObject({ status: 422, body: { code: 'TEST_BUST_RULE' } });
      expect(JSON.stringify(row)).toBe(before);

      await expect(saver.save(USER, id, saveBody(), config)).resolves.toMatchObject({
        replayed: false,
      });
      expect(row.revision).toBe(2);
    });

    it('validate com "bust": 422; com "full": 200 sem pendência', async () => {
      const world = composeWorld();

      const failure = await httpFailure(
        world.service.validate(USER, validateBody(toBust), world.config),
      );
      const ok = await world.service.validate(USER, validateBody(), world.config);

      expect(failure).toMatchObject({ status: 422, body: { code: 'TEST_BUST_RULE' } });
      expect(ok).toMatchObject({ issues: [], canCreate: true });
    });
  });

  describe('regra de pendência de teste (bloqueia)', () => {
    const blocking: SpotComposeIssueRule = () => [
      composeIssue('TEST_BLOCKING_ISSUE', 'regra de teste', { part: 3 }),
    ];
    registerEachTest(SPOT_COMPOSE_ISSUE_RULES as SpotComposeIssueRule[], blocking);

    it('a pendência sai no salvamento, na leitura e no validate, com canCreate falso', async () => {
      const world = await worldWithDraft();

      const saved = await world.saver.save(USER, world.id, saveBody(), world.config);
      const read = await world.service.get(USER, world.id, world.config);
      const checked = await world.service.validate(USER, validateBody(), world.config);

      for (const result of [saved, read, checked]) {
        expect(result.issues).toEqual([
          expect.objectContaining({ code: 'TEST_BLOCKING_ISSUE', part: 3, blocksCreate: true }),
        ]);
        expect(result.canCreate).toBe(false);
      }
    });
  });
});
