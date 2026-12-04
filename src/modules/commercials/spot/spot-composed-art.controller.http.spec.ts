import { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureHttpApp } from '../../../common/config/http-app.config';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeBlock, composeDescriptorFixture } from './domain/spot-compose-descriptor.testutil';
import { SpotComposedArtUploadService } from './services/spot-composed-art-upload.service';
import { SpotComposedArtController } from './spot-composed-art.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const USER = '00000000-0000-4000-8000-0000000000a1';
const SPOT = '00000000-0000-4000-8000-0000000000e1';
const URL = `/v1/commercials/spots/${SPOT}/composed-art`;
const RESULT = { uploadId: '00000000-0000-4000-8000-0000000000f9', cardId: 'card-2', spoken: true };
const DESCRIPTOR = composeDescriptorFixture();
composeBlock(DESCRIPTOR, 'offers').cards[1].price = '3,99';

const asUser: CanActivate = {
  canActivate(context: ExecutionContext) {
    context.switchToHttp().getRequest().user = { id: USER };
    return true;
  },
};
const open: CanActivate = { canActivate: () => true };

/** O controller com o multer real, o pipe global real e o filtro global; só o serviço e os guards são simulados. */
describe('POST spots/:id/composed-art (HTTP, multipart)', () => {
  const upload = jest.fn();
  let app: INestApplication;
  const env = {
    MC_FORMATS: process.env.MC_FORMATS,
    MC_SPOT_COMPOSED_ENABLED: process.env.MC_SPOT_COMPOSED_ENABLED,
  };

  beforeAll(async () => {
    process.env.MC_FORMATS = 'spot';
    process.env.MC_SPOT_COMPOSED_ENABLED = 'true';
    const moduleRef = await Test.createTestingModule({
      controllers: [SpotComposedArtController],
      providers: [{ provide: SpotComposedArtUploadService, useValue: { upload } }],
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
    upload.mockReset();
    // o filtro global escreve o erro no console fora de produção
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  const post = (descriptor: string | null = JSON.stringify(DESCRIPTOR)) => {
    const call = request(app.getHttpServer())
      .post(URL)
      .attach('art', Buffer.from('arte'), 'art.png');
    return descriptor === null ? call : call.field('descriptor', descriptor);
  };

  it('arte, plano da frente e descritor em texto: 201 com { uploadId, cardId, spoken }, e o serviço recebe o usuário, o spot, os arquivos e o descritor como instância do DTO', async () => {
    upload.mockResolvedValue(RESULT);

    const response = await post().attach('foreground', Buffer.from('frente'), 'foreground.png');

    expect(response.status).toBe(201);
    expect(response.body).toEqual(RESULT);
    const [userId, spotId, parsed] = upload.mock.calls[0];
    expect([userId, spotId]).toEqual([USER, SPOT]);
    expect(parsed.art.toString()).toBe('arte');
    expect(parsed.foreground.toString()).toBe('frente');
    expect(parsed.descriptor.constructor.name).toBe('SpotComposeDescriptorDto');
    expect(parsed.descriptor.blocks[2].cards[1].price).toBe('3,99');
  });

  it('sem o plano da frente: foreground null', async () => {
    upload.mockResolvedValue(RESULT);

    await post();

    expect(upload.mock.calls[0][2].foreground).toBeNull();
  });

  it('sem o campo art: 400, e o serviço não é chamado', async () => {
    const response = await request(app.getHttpServer())
      .post(URL)
      .field('descriptor', JSON.stringify(DESCRIPTOR));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).toMatch(/art must be a PNG file/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('sem o descritor, o `{}` que o pipe global deixa passar: 400 pela conferência da rota', async () => {
    const response = await post(null);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).toMatch(/descriptor must be a JSON object/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('descritor que não é JSON: 400, sem chamar o serviço', async () => {
    const response = await post('{descritor');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(upload).not.toHaveBeenCalled();
  });

  it('descritor JSON sem os blocos: 400 do pipe do descritor (e não 500 nas regras de estrutura)', async () => {
    const { blocks: _blocks, ...withoutBlocks } = DESCRIPTOR;

    const response = await post(JSON.stringify(withoutBlocks));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).toMatch(/blocks/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('pedido sem corpo nenhum: 400 com as duas falhas', async () => {
    const response = await request(app.getHttpServer()).post(URL);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).toMatch(/art.*descriptor/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('id que não é uuid: 400, sem chamar o serviço', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/commercials/spots/abc/composed-art')
      .field('descriptor', JSON.stringify(DESCRIPTOR))
      .attach('art', Buffer.from('arte'), 'art.png');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(upload).not.toHaveBeenCalled();
  });
});
