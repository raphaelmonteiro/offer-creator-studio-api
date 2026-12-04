import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { analyzeFigure } from '../domain/spot-character-figure';
import { FARMER_MASK } from '../domain/spot-character-rules.testutil';
import { COMPOSE_IDS, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotComposeCharacterContextLoader } from './spot-compose-character-context.loader';
import type { SpotCharacterCutout } from './spot-character-cutout.service';

const USER = 'u1';
const MASTER = 'master-1';

function setup() {
  const state = {
    kit: { id: COMPOSE_IDS.kit, userId: USER } as Partial<McCharacterKit> | null,
    bible: {
      status: 'approved',
      masterViewAssetId: MASTER,
    } as Partial<McCharacterBibleVersion> | null,
    queries: [] as string[],
  };
  const dataSource = {
    getRepository: (entity: unknown) => ({
      findOneBy: async () => {
        state.queries.push(entity === McCharacterKit ? 'kit' : 'bible');
        return entity === McCharacterKit ? state.kit : state.bible;
      },
    }),
  };
  const figure = analyzeFigure(FARMER_MASK);
  const cutouts = {
    resolve: jest.fn(
      async (_id?: string | null): Promise<SpotCharacterCutout> => ({
        ok: true,
        hash: 'h',
        url: '/uploads/h.png',
        figure,
      }),
    ),
    maskOf: jest.fn(async () => FARMER_MASK),
  };
  const loader = new SpotComposeCharacterContextLoader(dataSource as never, cutouts as never);
  const load = (document: SpotComposeDescriptor = composeDescriptorFixture(), userId = USER) =>
    loader.load({ userId, document });
  return { state, cutouts, load, figure };
}

describe('SpotComposeCharacterContextLoader (D-31 da 56)', () => {
  it('kit do usuário com ficha aprovada: o recorte com as medidas da figura e o alfa em pixels dela', async () => {
    const { load, figure, cutouts } = setup();
    const { character } = await load();
    expect(character).toMatchObject({
      kitId: COMPOSE_IDS.kit,
      bibleVersion: 3,
      cutout: {
        ok: true,
        width: 600,
        height: 1000,
        neckRatio: 0.22,
        face: figure.face,
        bands: figure.bands,
      },
    });
    expect(cutouts.resolve).toHaveBeenCalledWith(MASTER);
    const cutout = character.cutout as { alpha: (x: number, y: number) => number };
    expect(cutout.alpha(300, 500)).toBe(255);
    expect(cutout.alpha(5, 500)).toBe(0);
    expect([
      cutout.alpha(-1, 0),
      cutout.alpha(0, -1),
      cutout.alpha(600, 0),
      cutout.alpha(0, 1000),
    ]).toEqual([0, 0, 0, 0]);
  });

  it('ficha substituída também vale (D-30)', async () => {
    const { load, state } = setup();
    state.bible.status = 'superseded';
    expect((await load()).character).toMatchObject({ cutout: { ok: true } });
  });

  it('kit de outro usuário, apagado, ficha inexistente ou em rascunho: character null, sem erro e sem recorte', async () => {
    const other = setup();
    other.state.kit = null;
    expect(await other.load(undefined, 'u2')).toEqual({ character: null });
    const missingBible = setup();
    missingBible.state.bible = null;
    expect(await missingBible.load()).toEqual({ character: null });
    const draft = setup();
    draft.state.bible.status = 'draft';
    expect(await draft.load()).toEqual({ character: null });
    for (const world of [other, missingBible, draft])
      expect(world.cutouts.resolve).not.toHaveBeenCalled();
  });

  it('kit de outro usuário vale como inexistente: o dono do kit é conferido', async () => {
    const world = setup();
    world.state.kit = { id: COMPOSE_IDS.kit, userId: 'someone-else' };
    expect(await world.load()).toEqual({ character: null });
    expect(world.state.queries).toEqual(['kit']);
  });

  it('descritor sem bloco de personagem: null, sem consulta', async () => {
    const world = setup();
    const document = composeDescriptorFixture();
    document.blocks = document.blocks.filter((block) => block.type !== 'character');
    expect(await world.load(document)).toEqual({ character: null });
    expect(world.state.queries).toEqual([]);
  });

  it('recorte em falha vem como ok false com o motivo, sem ler o alfa', async () => {
    const world = setup();
    world.cutouts.resolve.mockResolvedValue({ ok: false, reason: 'BODY_TILE_BORDER_NOT_UNIFORM' });
    expect((await world.load()).character).toEqual({
      kitId: COMPOSE_IDS.kit,
      bibleVersion: 3,
      cutout: { ok: false, reason: 'BODY_TILE_BORDER_NOT_UNIFORM' },
    });
    expect(world.cutouts.maskOf).not.toHaveBeenCalled();
  });

  it('ficha aprovada sem vista mestre: o recorte recusa com NO_MASTER_VIEW', async () => {
    const world = setup();
    world.state.bible.masterViewAssetId = null;
    world.cutouts.resolve.mockImplementation(async (id: string | null) =>
      id ? ({ ok: true } as never) : { ok: false, reason: 'NO_MASTER_VIEW' },
    );
    expect((await world.load()).character).toMatchObject({
      cutout: { ok: false, reason: 'NO_MASTER_VIEW' },
    });
  });
});
