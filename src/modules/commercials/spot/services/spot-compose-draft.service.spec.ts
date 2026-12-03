import { randomUUID } from 'crypto';
import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from '../domain/spot-compose-descriptor.testutil';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { ValidateSpotComposeDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto, pipeErrors } from '../dto/spot-compose-dto.testutil';
import {
  composeWorld,
  createBody,
  httpFailure,
  OTHER_USER,
  USER,
} from './spot-compose-draft.testutil';

type Body = ReturnType<typeof createBody>;
/** O corpo de criar como o pipe o entrega ao serviço: o descritor já em instâncias dos DTOs. */
const asDto = (body: Body): CreateSpotComposeDraftDto =>
  ({
    ...body,
    document: body.document ? asDescriptorDto(body.document) : undefined,
  }) as CreateSpotComposeDraftDto;
const codes = (state: { issues: Array<{ code: string }> }) =>
  state.issues.map((issue) => issue.code);

describe('SpotComposeDraftService.create', () => {
  it('peça nova (D-13): 9:16, em branco, só o fundo branco, "Peça sem título", padrões e as pendências do personagem e da oferta', async () => {
    const { service, config } = composeWorld();
    const { state, created } = await service.create(USER, { creationKey: randomUUID() }, config);

    expect(created).toBe(true);
    expect(state.draft).toMatchObject({
      userId: USER,
      title: 'Peça sem título',
      tier: 'economico',
      preset: 'apresenta',
      format: '9:16',
      revision: 1,
      spotId: null,
      lastMutationId: null,
    });
    expect(state.draft.document).toMatchObject({
      format: '9:16',
      arrangement: 'blank',
      clientId: null,
      speech: {
        opening: { text: '', source: 'suggested' },
        closing: { text: '', source: 'suggested' },
      },
      blocks: [
        {
          type: 'background',
          fill: { kind: 'solid', color: '#FFFFFF' },
          ai: { prompt: '', generatedIds: [] },
          z: 0,
          visible: true,
        },
      ],
    });
    // A 57 copia esta peça: o descritor devolvido tem de passar pela forma do DTO, ou o primeiro POST dela daria 400.
    expect(await pipeErrors(ValidateSpotComposeDto, { document: state.draft.document })).toEqual(
      [],
    );
    expect(state.draft.document.blocks).toHaveLength(1);
    expect(codes(state)).toEqual([
      'SPOT_COMPOSE_CHARACTER_MISSING',
      'SPOT_COMPOSE_SPOKEN_OFFER_MISSING',
    ]);
    expect(state.canCreate).toBe(false);
  });

  it('criar com a peça montada: grava o mesmo descritor e título, sem pendência', async () => {
    const { service, config } = composeWorld();
    const { state } = await service.create(
      USER,
      asDto(createBody({ title: ' Ofertas da semana 49 ' })),
      config,
    );

    expect(state.draft.title).toBe('Ofertas da semana 49');
    expect(state.draft.document).toEqual(composeDescriptorFixture());
    expect(state).toMatchObject({ issues: [], canCreate: true });
  });

  it('duplo clique: a mesma creationKey devolve o mesmo rascunho e a mesma revisão, e só há uma linha', async () => {
    const { service, drafts, config } = composeWorld();
    const body = asDto(createBody());
    const first = await service.create(USER, body, config);

    const second = await service.create(USER, body, config);

    expect([first.created, second.created]).toEqual([true, false]);
    expect(second.state.draft.id).toBe(first.state.draft.id);
    expect(second.state.draft.revision).toBe(first.state.draft.revision);
    expect(drafts).toHaveLength(1);
  });

  it('a corrida que perde no índice único devolve a linha que ganhou', async () => {
    const { service, drafts, config, dataSource } = composeWorld();
    const body = asDto(createBody());
    const winner = (await service.create(USER, body, config)).state.draft;
    const lookup = jest.spyOn(dataSource.getRepository(McSpotComposeDraft), 'findOneBy');
    lookup.mockResolvedValueOnce(null);

    const raced = await service.create(USER, body, config);

    expect(raced.created).toBe(false);
    expect(raced.state.draft.id).toBe(winner.id);
    expect(drafts).toHaveLength(1);
  });

  it('a mesma chave de outro usuário cria um rascunho próprio', async () => {
    const { service, drafts, config } = composeWorld();
    const body = { creationKey: randomUUID() };
    const mine = await service.create(USER, body, config);
    const theirs = await service.create(OTHER_USER, body, config);

    expect(theirs.created).toBe(true);
    expect(theirs.state.draft.id).not.toBe(mine.state.draft.id);
    expect(drafts).toHaveLength(2);
  });

  it('premium e aponta são gravados mesmo com o premium indisponível, e a pendência avisa', async () => {
    const { service } = composeWorld();
    const config = composeConfigFixture({
      tiers: [
        { id: 'economico', available: true, modes: ['over_art'] },
        { id: 'premium', available: false, modes: ['over_art'] },
      ],
    });

    const { state } = await service.create(
      USER,
      asDto(createBody({ tier: 'premium', preset: 'aponta' })),
      config,
    );

    expect(state.draft).toMatchObject({ tier: 'premium', preset: 'aponta' });
    expect(codes(state)).toEqual(['SPOT_COMPOSE_TIER_UNAVAILABLE']);
  });

  const withDocument = (mutate: (d: SpotComposeDescriptor) => void): Body => {
    const body = createBody();
    mutate(body.document);
    return body;
  };
  const refusal = async (body: Body) => {
    const { service, drafts, config } = composeWorld();
    const failure = await httpFailure(service.create(USER, asDto(body), config));
    expect(drafts).toHaveLength(0);
    return failure;
  };

  it('estrutura inválida é 400 SPOT_COMPOSE_DOCUMENT_INVALID com o caminho, e nada é criado', async () => {
    const failure = await refusal(withDocument((d) => (d.blocks[0].visible = false)));
    expect(failure).toMatchObject({
      status: 400,
      body: { code: 'SPOT_COMPOSE_DOCUMENT_INVALID', details: { path: 'blocks[0].visible' } },
    });
  });

  it('regra de preço é 422 com o card em details, e nada é criado', async () => {
    const failure = await refusal(
      withDocument((d) => (composeBlock(d, 'offers').cards[2].price = '0')),
    );
    expect(failure).toMatchObject({
      status: 422,
      body: {
        code: 'SPOT_OFFER_PRICE_UNREADABLE',
        details: { cardId: COMPOSE_IDS.card(3), field: 'price' },
      },
    });
  });

  it('foto, cliente e personagem que não existem são 404, cada um com o código de hoje e o id', async () => {
    const photo = composeWorld();
    photo.images.clear();
    const noClient = composeWorld();
    noClient.clients.clear();
    const noKit = composeWorld();
    noKit.kits.clear();
    const failures = await Promise.all(
      [photo, noClient, noKit].map((world) =>
        httpFailure(world.service.create(USER, asDto(createBody()), world.config)),
      ),
    );

    expect(failures.map((failure) => [failure.status, failure.body.code])).toEqual([
      [404, 'SPOT_GALLERY_IMAGE_NOT_FOUND'],
      [404, 'CLIENT_NOT_FOUND'],
      [404, 'BIBLE_NOT_FOUND'],
    ]);
    expect(failures.slice(1).map((failure) => failure.body.message)).toEqual([
      'Cliente não encontrado.',
      'Personagem não encontrado.',
    ]);
    expect(failures[0].body.details).toMatchObject({ elementId: COMPOSE_IDS.card(1) });
    expect(failures[1].body.details).toMatchObject({ clientId: COMPOSE_IDS.client });
    expect(failures[2].body.details).toMatchObject({ kitId: COMPOSE_IDS.kit });
  });

  it('kit de outro usuário vale como inexistente; ficha superseded é aceita; só draft é 422 BIBLE_NOT_APPROVED', async () => {
    const other = composeWorld();
    other.kits.get(COMPOSE_IDS.kit).userId = OTHER_USER;
    const superseded = composeWorld();
    superseded.bibles[0].status = 'superseded';
    const draft = composeWorld();
    draft.bibles[0].status = 'draft';

    expect(
      await httpFailure(other.service.create(USER, asDto(createBody()), other.config)),
    ).toMatchObject({
      status: 404,
      body: { code: 'BIBLE_NOT_FOUND', message: 'Personagem não encontrado.' },
    });
    const accepted = await superseded.service.create(USER, asDto(createBody()), superseded.config);
    expect(accepted.state.issues).toEqual([]);
    expect(
      await httpFailure(draft.service.create(USER, asDto(createBody()), draft.config)),
    ).toMatchObject({
      status: 422,
      body: { code: 'BIBLE_NOT_APPROVED' },
    });
  });
});
