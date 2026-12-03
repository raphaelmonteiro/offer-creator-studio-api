import { randomUUID } from 'crypto';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import {
  composeWorld,
  createBody,
  httpFailure,
  OTHER_USER,
  USER,
} from './spot-compose-draft.testutil';

const asDto = (body: ReturnType<typeof createBody>): CreateSpotComposeDraftDto =>
  ({ ...body, document: asDescriptorDto(body.document) }) as CreateSpotComposeDraftDto;
const codes = (state: { issues: Array<{ code: string }> }) =>
  state.issues.map((issue) => issue.code);

describe('SpotComposeDraftService.get', () => {
  it('reabre o rascunho do dono com as pendências recalculadas agora', async () => {
    const world = composeWorld();
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);
    expect(state.issues).toEqual([]);

    const reopened = await world.service.get(USER, state.draft.id, world.config);

    expect(reopened.draft.document).toEqual(composeDescriptorFixture());
    expect(reopened).toMatchObject({ issues: [], canCreate: true });
  });

  it('foto, cliente e personagem que sumiram viram pendência, sem 404; a ficha em rascunho não derruba a leitura', async () => {
    const world = composeWorld();
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);
    const offers = composeBlock(state.draft.document, 'offers');
    world.images.delete(offers.cards[2].galleryImageId);
    world.clients.clear();
    world.kits.clear();

    const reopened = await world.service.get(USER, state.draft.id, world.config);

    expect(codes(reopened)).toEqual([
      'SPOT_COMPOSE_IMAGE_GONE',
      'SPOT_COMPOSE_CLIENT_GONE',
      'SPOT_COMPOSE_CHARACTER_GONE',
    ]);
    expect(reopened.issues[0].message).toBe(
      'A foto de "Frango Assado" não existe mais. Troque a foto.',
    );
    expect(reopened.canCreate).toBe(false);

    world.kits.set(state.draft.document.blocks[4]['kitId'], {
      id: state.draft.document.blocks[4]['kitId'],
      userId: USER,
    });
    world.bibles[0].status = 'draft';
    expect(codes(await world.service.get(USER, state.draft.id, world.config))).not.toContain(
      'SPOT_COMPOSE_CHARACTER_GONE',
    );
  });

  it('rascunho de outro usuário ou que não existe: 404 SPOT_COMPOSE_DRAFT_NOT_FOUND', async () => {
    const world = composeWorld();
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);

    const foreign = await httpFailure(world.service.get(OTHER_USER, state.draft.id, world.config));
    const missing = await httpFailure(world.service.get(USER, randomUUID(), world.config));

    for (const failure of [foreign, missing]) {
      expect(failure).toMatchObject({
        status: 404,
        body: { code: 'SPOT_COMPOSE_DRAFT_NOT_FOUND', message: 'Rascunho não encontrado' },
      });
    }
  });

  it('a leitura faz uma consulta do cliente: a checagem de referência lê o que o carregador trouxe', async () => {
    const world = composeWorld();
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);
    world.queries.client = 0;

    await world.service.get(USER, state.draft.id, world.config);

    expect(world.queries.client).toBe(1);
  });
});

describe('SpotComposeDraftService.list', () => {
  async function seeded() {
    const world = composeWorld();
    const make = async (user: string, title: string, savedAt: string) => {
      // o kit de teste é do USER: o rascunho de outro usuário nasce como peça nova
      const body =
        user === USER ? asDto(createBody({ title })) : { creationKey: randomUUID(), title };
      const { state } = await world.service.create(user, body, world.config);
      state.draft.updatedAt = new Date(savedAt);
      return state.draft;
    };
    const older = await make(USER, 'Antigo', '2026-12-01T10:00:00Z');
    const converted = await make(USER, 'Já virou vídeo', '2026-12-02T10:00:00Z');
    const newer = await make(USER, 'Novo', '2026-12-03T10:00:00Z');
    await make(OTHER_USER, 'De outro', '2026-12-03T11:00:00Z');
    converted.spotId = randomUUID();
    return { world, older, newer };
  }

  it('só os do usuário que não viraram vídeo, do último salvamento para o primeiro, com total', async () => {
    const { world, older, newer } = await seeded();

    const page = await world.service.list(USER, {}, world.config);

    expect(page).toMatchObject({ total: 2, page: 1, limit: 20 });
    expect(page.items).toEqual([
      {
        id: newer.id,
        title: 'Novo',
        format: '9:16',
        savedAt: new Date('2026-12-03T10:00:00Z'),
        canCreate: true,
      },
      {
        id: older.id,
        title: 'Antigo',
        format: '9:16',
        savedAt: new Date('2026-12-01T10:00:00Z'),
        canCreate: true,
      },
    ]);
  });

  it('pagina com page e limit, e o canCreate vem das pendências de agora', async () => {
    const { world, older, newer } = await seeded();
    const { cards } = composeBlock(newer.document, 'offers');
    world.images.delete(cards[0].galleryImageId);

    const second = await world.service.list(USER, { page: 2, limit: 1 }, world.config);
    const first = await world.service.list(USER, { page: 1, limit: 1 }, world.config);

    expect(second).toMatchObject({ total: 2, page: 2, limit: 1 });
    expect(second.items.map((item) => item.id)).toEqual([older.id]);
    expect(first.items.map((item) => [item.id, item.canCreate])).toEqual([[newer.id, false]]);
  });
});

describe('SpotComposeDraftService.remove', () => {
  it('apaga a linha na transação e só depois do commit chama os provedores, com o id', async () => {
    const calls: string[] = [];
    const world = composeWorld({
      afterDelete: [{ afterDelete: async (id) => void calls.push(`provider:${id}`) }],
    });
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);
    world.events.length = 0;
    const order = jest.fn();
    const provider = { afterDelete: async (id: string) => order(world.events.slice(), id) };
    const withProvider = composeWorld({ afterDelete: [provider] });
    const created = await withProvider.service.create(
      USER,
      asDto(createBody()),
      withProvider.config,
    );
    withProvider.events.length = 0;

    expect(await world.service.remove(USER, state.draft.id)).toEqual({ id: state.draft.id });
    await withProvider.service.remove(USER, created.state.draft.id);

    expect(world.drafts).toHaveLength(0);
    expect(calls).toEqual([`provider:${state.draft.id}`]);
    expect(order).toHaveBeenCalledWith(['deleted', 'commit'], created.state.draft.id);
    await expect(world.service.get(USER, state.draft.id, world.config)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('uma falha de provedor não muda o 200, e os outros provedores ainda rodam', async () => {
    const ran = jest.fn();
    const world = composeWorld({
      afterDelete: [
        { afterDelete: async () => Promise.reject(new Error('disco cheio')) },
        { afterDelete: async (id) => ran(id) },
      ],
    });
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);

    await expect(world.service.remove(USER, state.draft.id)).resolves.toEqual({
      id: state.draft.id,
    });

    expect(ran).toHaveBeenCalledWith(state.draft.id);
  });

  it('apagar duas vezes ou o de outro usuário é 404, a linha fica e nenhum provedor roda', async () => {
    const ran = jest.fn();
    const world = composeWorld({ afterDelete: [{ afterDelete: async (id) => ran(id) }] });
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);

    const foreign = await httpFailure(world.service.remove(OTHER_USER, state.draft.id));
    expect(foreign).toMatchObject({ status: 404, body: { code: 'SPOT_COMPOSE_DRAFT_NOT_FOUND' } });
    expect(world.drafts).toHaveLength(1);
    expect(ran).not.toHaveBeenCalled();

    await world.service.remove(USER, state.draft.id);
    const again = await httpFailure(world.service.remove(USER, state.draft.id));
    expect(again.status).toBe(404);
    expect(ran).toHaveBeenCalledTimes(1);
  });
});
