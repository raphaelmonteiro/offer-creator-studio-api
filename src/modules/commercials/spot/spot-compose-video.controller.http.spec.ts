import { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureHttpApp } from '../../../common/config/http-app.config';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeDescriptorHash } from './domain/spot-compose-descriptor-hash';
import { composeDescriptorFixture } from './domain/spot-compose-descriptor.testutil';
import { SpotComposeVideoService } from './services/spot-compose-video.service';
import { SpotComposeVideoController } from './spot-compose-video.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const USER = '00000000-0000-4000-8000-0000000000a1';
const DRAFT = '00000000-0000-4000-8000-0000000000d1';
const SPOT = '00000000-0000-4000-8000-0000000000e1';
const HASH = composeDescriptorHash(composeDescriptorFixture());
const URL = `/v1/commercials/spots/compose/drafts/${DRAFT}/video`;

const asUser: CanActivate = {
  canActivate(context: ExecutionContext) {
    context.switchToHttp().getRequest().user = { id: USER };
    return true;
  },
};
const open: CanActivate = { canActivate: () => true };

/** O controller com o multer real, o pipe global real e o filtro global; só o serviço e os guards são simulados. */
describe('POST drafts/:id/video (HTTP, multipart)', () => {
  const create = jest.fn();
  let app: INestApplication;
  const env = {
    MC_FORMATS: process.env.MC_FORMATS,
    MC_SPOT_COMPOSED_ENABLED: process.env.MC_SPOT_COMPOSED_ENABLED,
  };

  beforeAll(async () => {
    process.env.MC_FORMATS = 'spot';
    process.env.MC_SPOT_COMPOSED_ENABLED = 'true';
    const moduleRef = await Test.createTestingModule({
      controllers: [SpotComposeVideoController],
      providers: [{ provide: SpotComposeVideoService, useValue: { create } }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(asUser)
      .overrideGuard(McEnabledGuard)
      .useValue(open)
      .overrideGuard(SpotComposedEnabledGuard)
      .useValue(open)
      .compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    configureHttpApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  beforeEach(() => {
    create.mockReset();
    // o filtro global escreve o erro no console fora de produção
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('arte, plano da frente, revisão e hash: 201 com o spotId, e o serviço recebe os arquivos, a revisão como número e o hash', async () => {
    create.mockResolvedValue({ spotId: SPOT, replayed: false });

    const response = await request(app.getHttpServer())
      .post(URL)
      .field('expectedRevision', '7')
      .field('descriptorHash', HASH)
      .attach('art', Buffer.from('arte'), 'art.png')
      .attach('foreground', Buffer.from('frente'), 'foreground.png');

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ spotId: SPOT, replayed: false });
    const [userId, draftId, parsed] = create.mock.calls[0];
    expect([userId, draftId]).toEqual([USER, DRAFT]);
    expect(parsed.art.toString()).toBe('arte');
    expect(parsed.foreground.toString()).toBe('frente');
    expect([parsed.expectedRevision, parsed.descriptorHash]).toEqual([7, HASH]);
  });

  it('a repetição responde 200 com replayed: true', async () => {
    create.mockResolvedValue({ spotId: SPOT, replayed: true });

    const response = await request(app.getHttpServer())
      .post(URL)
      .field('expectedRevision', '7')
      .field('descriptorHash', HASH)
      .attach('art', Buffer.from('arte'), 'art.png');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ spotId: SPOT, replayed: true });
  });

  it('sem o campo art: 400, e o serviço não é chamado', async () => {
    const response = await request(app.getHttpServer())
      .post(URL)
      .field('expectedRevision', '7')
      .field('descriptorHash', HASH);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(create).not.toHaveBeenCalled();
  });

  it('corpo multipart sem nenhum campo de texto, o `{}` que o pipe global deixa passar: 400 pela conferência da rota, sem chamar o serviço', async () => {
    const response = await request(app.getHttpServer())
      .post(URL)
      .attach('art', Buffer.from('arte'), 'art.png');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).toMatch(/expectedRevision/);
    expect(create).not.toHaveBeenCalled();
  });

  it('pedido sem corpo nenhum: 400 com as três falhas', async () => {
    const response = await request(app.getHttpServer()).post(URL);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).toMatch(/art.*expectedRevision.*descriptorHash/);
    expect(create).not.toHaveBeenCalled();
  });

  it('id que não é uuid: 400, sem chamar o serviço', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/commercials/spots/compose/drafts/abc/video')
      .field('expectedRevision', '7')
      .field('descriptorHash', HASH)
      .attach('art', Buffer.from('arte'), 'art.png');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(create).not.toHaveBeenCalled();
  });
});
