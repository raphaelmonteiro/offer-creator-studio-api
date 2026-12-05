import type { Response } from 'express';
import { randomUUID } from 'crypto';
import { composeDescriptorFixture, COMPOSE_IDS } from './domain/spot-compose-descriptor.testutil';
import type { CreateSpotComposeDraftDto } from './dto/spot-compose-draft.dto';
import { asDescriptorDto } from './dto/spot-compose-dto.testutil';
import { saveBody, validateBody } from './services/spot-compose-draft-save.testutil';
import {
  composeWorld,
  fakeGalleryUrl,
  httpFailure,
  USER,
} from './services/spot-compose-draft.testutil';
import { SpotComposeController } from './spot-compose.controller';

const user = { id: USER };
const ENV = ['MC_FORMATS', 'MC_SPOT_COMPOSED_ENABLED'] as const;
const ALL_URLS = Object.fromEntries(
  [1, 2, 3, 4, 5, 6].map((n) => [COMPOSE_IDS.image(n), fakeGalleryUrl(COMPOSE_IDS.image(n))]),
);

function setup() {
  const world = composeWorld();
  const controller = new SpotComposeController(world.service, world.saver);
  const res = { status: jest.fn() } as unknown as Response;
  const create = (dto: Partial<CreateSpotComposeDraftDto>) =>
    controller.create(
      user,
      { creationKey: randomUUID(), ...dto } as CreateSpotComposeDraftDto,
      res,
    );
  return { world, controller, create };
}

describe('SpotComposeController: galleryImageUrls ao lado de document (D-28 da 60)', () => {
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
  });

  it('POST (201 e 200), GET e PUT (replayed falso e verdadeiro) trazem o campo, e document segue sem endereço', async () => {
    const { controller, create } = setup();
    const document = asDescriptorDto(composeDescriptorFixture());
    const dto = { creationKey: randomUUID(), document };
    const created = await create(dto);
    const again = await create(dto);
    const read = await controller.get(user, created.id);
    const body = saveBody();
    const put = await controller.save(user, created.id, body);
    const replay = await controller.save(user, created.id, body);

    expect([put.replayed, replay.replayed]).toEqual([false, true]);
    for (const response of [created, again, read, put, replay]) {
      expect(response.galleryImageUrls).toStrictEqual(ALL_URLS);
      expect(response.document).toStrictEqual(composeDescriptorFixture());
      expect(JSON.stringify(response.document)).not.toContain('http://');
    }
  });

  it('peça nova sem document: {}', async () => {
    const { create } = setup();

    expect((await create({})).galleryImageUrls).toStrictEqual({});
  });

  it('a conferência, a lista e o erro não trazem o campo (as chaves da conferência não mudam)', async () => {
    const { controller, create } = setup();
    const created = await create({ document: asDescriptorDto(composeDescriptorFixture()) });

    const checked = await controller.validate(user, validateBody());
    const list = await controller.list(user, {});
    const conflict = await httpFailure(
      controller.save(user, created.id, saveBody({ expectedRevision: 9 })),
    );

    expect(Object.keys(checked).sort()).toEqual(['canCreate', 'issues', 'speech', 'video']);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).not.toHaveProperty('galleryImageUrls');
    expect(JSON.stringify(conflict.body)).not.toContain('galleryImageUrls');
  });
});
