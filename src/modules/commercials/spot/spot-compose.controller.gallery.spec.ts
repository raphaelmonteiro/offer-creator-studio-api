import type { Response } from 'express';
import { randomUUID } from 'crypto';
import { overrideEnv } from '../../../shared/testing/e2e-app';
import { composeDescriptorFixture } from './domain/spot-compose-descriptor.testutil';
import type { CreateSpotComposeDraftDto } from './dto/spot-compose-draft.dto';
import { asDescriptorDto } from './dto/spot-compose-dto.testutil';
import { saveBody, validateBody } from './services/spot-compose-draft-save.testutil';
import {
  composeFixtureGalleryUrls,
  composeWorld,
  httpFailure,
  USER,
} from './services/spot-compose-draft.testutil';
import { SpotComposeController } from './spot-compose.controller';

const user = { id: USER };
const ALL_URLS = composeFixtureGalleryUrls();

function setup() {
  const world = composeWorld();
  const controller = new SpotComposeController(world.service, world.saver, {} as never);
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
  let restoreEnv: () => void;
  beforeEach(() => {
    restoreEnv = overrideEnv({ MC_FORMATS: 'spot', MC_SPOT_COMPOSED_ENABLED: 'true' });
  });
  afterEach(() => restoreEnv());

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
