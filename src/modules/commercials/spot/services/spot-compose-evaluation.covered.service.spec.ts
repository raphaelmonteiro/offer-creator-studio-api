import { COMPOSE_IDS, composeBlock } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { saveBody, validateBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { composeWorld, USER } from './spot-compose-draft.testutil';

/** "Cupim Bovino" (o quarto card) passa a x 0,50: cobre uma parte de "Frango Assado" (o terceiro). */
const coverFrango = (d: SpotComposeDescriptor) => {
  const cupim = composeBlock(d, 'offers').cards[3];
  cupim.name = 'Cupim Bovino';
  cupim.rect.x = 0.5;
};

const coveredOf = (issues: Array<{ code: string }>) =>
  issues.filter((issue) => issue.code === 'SPOT_COMPOSE_CARD_COVERED');

describe('SPOT_COMPOSE_CARD_COVERED nas rotas de avaliação', () => {
  it('validate: a pendência sai no card de baixo e nada é gravado', async () => {
    const world = composeWorld();

    const result = await world.service.validate(USER, validateBody(coverFrango), world.config);

    expect(coveredOf(result.issues)).toEqual([
      expect.objectContaining({
        part: 3,
        elementId: COMPOSE_IDS.card(3),
        message:
          'O card "Frango Assado" está embaixo do card "Cupim Bovino". Afaste os cards se quiser que os dois apareçam.',
        blocksCreate: false,
      }),
    ]);
    expect(result.canCreate).toBe(true);
    expect(world.drafts).toHaveLength(0);
  });

  it('salvar com a sobreposição traz a pendência, a leitura também, e afastar o card e salvar a tira', async () => {
    const world = await worldWithDraft();

    const saved = await world.saver.save(USER, world.id, saveBody({}, coverFrango), world.config);
    const read = await world.service.get(USER, world.id, world.config);
    const apart = await world.saver.save(
      USER,
      world.id,
      saveBody({ expectedRevision: 2 }),
      world.config,
    );

    expect(coveredOf(saved.issues)).toHaveLength(1);
    expect(coveredOf(read.issues)).toHaveLength(1);
    expect(coveredOf(apart.issues)).toEqual([]);
    expect(apart.canCreate).toBe(true);
  });
});
