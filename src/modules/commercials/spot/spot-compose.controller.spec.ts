import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { Response } from 'express';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeDescriptorFixture } from './domain/spot-compose-descriptor.testutil';
import * as speechOf from './domain/spot-compose-speech-of';
import * as videoOf from './domain/spot-compose-video-of';
import type {
  CreateSpotComposeDraftDto,
  SaveSpotComposeDraftDto,
  ValidateSpotComposeDto,
} from './dto/spot-compose-draft.dto';
import { asDescriptorDto } from './dto/spot-compose-dto.testutil';
import { McSpotComposeDraft } from './entities/mc-spot-compose-draft.entity';
import { composeWorld, httpFailure, USER } from './services/spot-compose-draft.testutil';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';
import { SpotComposeController } from './spot-compose.controller';

const ENV = ['MC_FORMATS', 'MC_SPOT_COMPOSED_ENABLED'] as const;
const user = { id: USER };

function setup() {
  const world = composeWorld();
  const controller = new SpotComposeController(world.service, world.saver, {} as never);
  const res = { status: jest.fn() };
  const asRes = res as unknown as Response;
  const document = () => asDescriptorDto(composeDescriptorFixture());
  const create = (over: Record<string, unknown> = {}) =>
    controller.create(
      user,
      { creationKey: randomUUID(), document: document(), ...over } as CreateSpotComposeDraftDto,
      asRes,
    );
  const body = (revision: number, over: Record<string, unknown> = {}) =>
    ({
      mutationId: randomUUID(),
      expectedRevision: revision,
      title: 'Ofertas',
      tier: 'economico',
      preset: 'apresenta',
      document: document(),
      ...over,
    }) as SaveSpotComposeDraftDto;
  return { world, controller, res, create, body, document };
}

describe('SpotComposeController', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const name of ENV) saved[name] = process.env[name];
    process.env.MC_FORMATS = 'spot';
    process.env.MC_SPOT_COMPOSED_ENABLED = 'true';
  });
  afterEach(() => {
    for (const name of ENV) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    jest.restoreAllMocks();
  });

  it('guards na ordem do contrato: JWT (401), McEnabledGuard (MC_DISABLED) e o guard do modo', () => {
    expect(Reflect.getMetadata('__guards__', SpotComposeController)).toEqual([
      JwtAuthGuard,
      McEnabledGuard,
      SpotComposedEnabledGuard,
    ]);
  });

  it('as seis rotas, com método e caminho do contrato, sob commercials/spots/compose', () => {
    const proto = SpotComposeController.prototype;
    const route = (name: keyof SpotComposeController) => [
      Reflect.getMetadata(METHOD_METADATA, proto[name]),
      Reflect.getMetadata(PATH_METADATA, proto[name]),
    ];

    expect(Reflect.getMetadata(PATH_METADATA, SpotComposeController)).toBe(
      'commercials/spots/compose',
    );
    // RequestMethod: GET 0, POST 1, PUT 2, DELETE 3
    expect((['create', 'list', 'get', 'save', 'remove', 'validate'] as const).map(route)).toEqual([
      [1, 'drafts'],
      [0, 'drafts'],
      [0, 'drafts/:id'],
      [2, 'drafts/:id'],
      [3, 'drafts/:id'],
      [1, 'validate'],
    ]);
  });

  it('criar responde 201 (o padrão do POST) e a repetição da creationKey 200, com o mesmo rascunho', async () => {
    const { controller, res, document } = setup();
    const dto = { creationKey: randomUUID(), document: document() } as CreateSpotComposeDraftDto;
    const first = await controller.create(user, dto, res as unknown as Response);
    expect(res.status).not.toHaveBeenCalled();

    const again = await controller.create(user, dto, res as unknown as Response);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({
      title: 'Peça sem título',
      tier: 'economico',
      preset: 'apresenta',
      revision: 1,
      spotId: null,
      issues: [],
      canCreate: true,
    });
    expect(first.savedAt).toBeInstanceOf(Date);
    expect(first).not.toHaveProperty('userId');
    expect(first).not.toHaveProperty('creationKey');
  });

  describe('speech e video', () => {
    it('as quatro respostas trazem os dois campos; a lista e o erro não', async () => {
      const { controller, create, body, world } = setup();
      const created = await create();
      const read = await controller.get(user, created.id);
      const put = await controller.save(user, created.id, body(1));
      const checked = await controller.validate(user, {
        document: asDescriptorDto(composeDescriptorFixture()),
      } as ValidateSpotComposeDto);
      const list = await controller.list(user, {});
      const conflict = await httpFailure(controller.save(user, created.id, body(1)));

      for (const response of [created, read, put, checked]) {
        expect(response.speech).toEqual({ estimatedS: 26.3, minS: 0, maxS: 30 });
        expect(response.video).toEqual({
          estimateUsd: 1.34,
          durationS: 26,
          takes: 1,
          ceilingUsd: 3,
          unavailableReason: null,
        });
      }
      expect(list.items[0]).not.toHaveProperty('speech');
      expect(list.items[0]).not.toHaveProperty('video');
      expect(JSON.stringify(conflict.body)).not.toMatch(/speech|video/);
      expect(world.drafts).toHaveLength(1);
    });

    it('ceilingUsd é 3 com Econômico e 7 com Premium, na criação e no salvamento', async () => {
      const { controller, create, body } = setup();
      const premium = await create({ tier: 'premium' });
      expect(premium.video.ceilingUsd).toBe(7);

      const economy = await controller.save(user, premium.id, body(1, { tier: 'economico' }));
      expect(economy.video.ceilingUsd).toBe(3);
      const back = await controller.save(user, premium.id, body(2, { tier: 'premium' }));
      expect(back.video.ceilingUsd).toBe(7);
    });

    it('a estimativa acompanha a qualidade do rascunho: Premium sem o motor liberado não tem número, e o Econômico volta a ter', async () => {
      const { controller, create, body } = setup();
      const premium = await create({ tier: 'premium' });
      expect(premium.video).toMatchObject({
        estimateUsd: null,
        durationS: 26,
        takes: null,
        ceilingUsd: 7,
        unavailableReason: 'tier_unavailable',
      });

      const economy = await controller.save(user, premium.id, body(1, { tier: 'economico' }));
      expect(economy.video).toMatchObject({ estimateUsd: 1.34, takes: 1, unavailableReason: null });
    });

    it('um ponto só: trocar composeSpeechOf e composeVideoOf muda as quatro respostas, sem outra mudança', async () => {
      const { controller, create, body } = setup();
      jest
        .spyOn(speechOf, 'composeSpeechOf')
        .mockReturnValue({ estimatedS: 12.5, minS: 15, maxS: 30 });
      jest.spyOn(videoOf, 'composeVideoOf').mockReturnValue({
        estimateUsd: 2.44,
        durationS: 24,
        takes: 4,
        ceilingUsd: 3,
        unavailableReason: null,
      });
      const created = await create();
      const read = await controller.get(user, created.id);
      const put = await controller.save(user, created.id, body(1));
      const checked = await controller.validate(user, {
        document: asDescriptorDto(composeDescriptorFixture()),
      } as ValidateSpotComposeDto);

      for (const response of [created, read, put, checked]) {
        expect(response.speech.estimatedS).toBe(12.5);
        expect(response.video.estimateUsd).toBe(2.44);
      }
    });
  });

  it('salvar devolve o rascunho com replayed, e o reenvio do mesmo mutationId também, sem gravar', async () => {
    const { controller, create, body, world } = setup();
    const created = await create();
    const request = body(1);
    const first = await controller.save(user, created.id, request);
    const update = jest.spyOn(world.dataSource.getRepository(McSpotComposeDraft), 'update');

    const again = await controller.save(user, created.id, request);

    expect([first.replayed, first.revision]).toEqual([false, 2]);
    expect([again.replayed, again.revision]).toEqual([true, 2]);
    expect(update).not.toHaveBeenCalled();
  });

  it('o validate confere sem gravar nada: nenhuma linha nova, nenhuma escrita', async () => {
    const { controller, world, document } = setup();
    const write = jest.spyOn(world.dataSource.getRepository(McSpotComposeDraft), 'save');
    const update = jest.spyOn(world.dataSource.getRepository(McSpotComposeDraft), 'update');
    const noOffers = document();
    noOffers.blocks = noOffers.blocks.filter((block) => block.type !== 'offers');
    noOffers.speech.opening.text = '';
    noOffers.speech.closing.text = '';

    const result = await controller.validate(user, {
      document: noOffers,
    } as ValidateSpotComposeDto);

    expect(result.issues.map((issue) => issue.code)).toContain('SPOT_COMPOSE_SPEECH_MISSING');
    expect(result.canCreate).toBe(false);
    expect(Object.keys(result).sort()).toEqual(['canCreate', 'issues', 'speech', 'video']);
    expect(write).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(world.drafts).toHaveLength(0);
  });

  it('o validate traz o speech.estimatedS do descritor enviado (sem fala, 0) e não grava', async () => {
    const { controller, world, document } = setup();
    const silent = document();
    silent.speech.opening.text = '';
    silent.speech.closing.text = '';
    silent.blocks.forEach((block) => {
      if (block.type === 'offers') block.cards.forEach((card) => (card.spokenOrder = null));
    });

    const withSpeech = await controller.validate(user, {
      document: document(),
    } as ValidateSpotComposeDto);
    const withoutSpeech = await controller.validate(user, {
      document: silent,
    } as ValidateSpotComposeDto);

    expect(withSpeech.speech).toEqual({ estimatedS: 26.3, minS: 0, maxS: 30 });
    expect(withoutSpeech.speech).toEqual({ estimatedS: 0, minS: 0, maxS: 30 });
    expect(world.drafts).toHaveLength(0);
  });

  it('validate recusa como o salvamento: 404 de referência e 422 de regra', async () => {
    const { controller, world, document } = setup();
    world.images.clear();
    const missingPhoto = await httpFailure(
      controller.validate(user, { document: document() } as ValidateSpotComposeDto),
    );
    const bad = document();
    bad.blocks.forEach((block) => {
      if (block.type === 'offers') block.cards[0].price = '0';
    });
    const badPrice = await httpFailure(
      controller.validate(user, { document: bad } as ValidateSpotComposeDto),
    );

    expect([missingPhoto.status, missingPhoto.body.code]).toEqual([
      404,
      'SPOT_GALLERY_IMAGE_NOT_FOUND',
    ]);
    expect([badPrice.status, badPrice.body.code]).toEqual([422, 'SPOT_OFFER_PRICE_UNREADABLE']);
  });

  it('validate conta qualquer fundo gerado além do limite (sem rascunho salvo), como o POST', async () => {
    const { controller, document } = setup();
    const crowded = document();
    crowded.blocks.forEach((block) => {
      if (block.type === 'background')
        block.ai.generatedIds = Array.from({ length: 16 }, () => randomUUID());
    });

    const failure = await httpFailure(
      controller.validate(user, { document: crowded } as ValidateSpotComposeDto),
    );

    expect(failure).toMatchObject({
      status: 422,
      body: { code: 'SPOT_COMPOSE_BACKGROUNDS_LIMIT', details: { max: 15, count: 16 } },
    });
  });

  it('apagar devolve só o id, e o usuário do token é quem vale (outro usuário: 404)', async () => {
    const { controller, create } = setup();
    const created = await create();
    const foreign = await httpFailure(controller.remove({ id: 'outro' }, created.id));
    expect(foreign.status).toBe(404);

    await expect(controller.remove(user, created.id)).resolves.toEqual({ id: created.id });
  });
});
