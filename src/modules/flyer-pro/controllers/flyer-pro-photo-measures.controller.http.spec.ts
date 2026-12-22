import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as request from 'supertest';
import { configureHttpApp } from '../../../common/config/http-app.config';
import { ResponseInterceptor } from '../../../common/interceptors/response.interceptor';
import { productPhoto } from '../../../shared/image/product-photo.testutil';
import { fakeConfig } from '../../ai/utils/openai-chat.testutil';
import { AuthService } from '../../auth/auth.service';
import { JwtStrategy } from '../../auth/strategies/jwt.strategy';
import { GalleryPhotoMeasureService } from '../../gallery/gallery-photo-measure.service';
import { FlyerProImageSizeService } from '../services/flyer-pro-image-size.service';
import { FlyerProPhotoMeasureService } from '../services/flyer-pro-photo-measure.service';
import { fakeGalleryPhotos, galleryPhotoRecord } from '../testing/flyer-pro-photo-measure.testutil';
import { FlyerProPhotoMeasuresController } from './flyer-pro-photo-measures.controller';

const SECRET = 'segredo-do-teste';
const URL = '/v1/flyer-pro/photo-measures';
const CAN = '00000000-0000-4000-8000-00000000000a';
const GONE = '00000000-0000-4000-8000-00000000000b';
const ABSENT = '00000000-0000-4000-8000-00000000000f';

/** O controller com o guard JWT, o pipe, o filtro, o envelope e a medida reais; só a Galeria e o usuário são simulados. */
describe('POST /v1/flyer-pro/photo-measures (contrato)', () => {
  let app: INestApplication;
  let uploads: string;
  const gallery = fakeGalleryPhotos([
    galleryPhotoRecord(CAN, 'can.png'),
    galleryPhotoRecord(GONE, 'gone.png'),
  ]);

  beforeAll(async () => {
    uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-measure-http-'));
    await fs.mkdir(path.join(uploads, 'gallery'));
    await fs.writeFile(
      path.join(uploads, 'gallery', 'can.png'),
      await productPhoto({ product: { left: 300, top: 200, width: 400, height: 600 } }),
    );
    const config = fakeConfig({ JWT_SECRET: SECRET, UPLOAD_DEST: uploads });
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [FlyerProPhotoMeasuresController],
      providers: [
        FlyerProPhotoMeasureService,
        FlyerProImageSizeService,
        JwtStrategy,
        { provide: ConfigService, useValue: config },
        { provide: AuthService, useValue: { validateUserById: async (id: string) => ({ id }) } },
        { provide: GalleryPhotoMeasureService, useValue: gallery },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    configureHttpApp(app);
    await app.init();
    // o filtro global escreve o erro no console fora de produção
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterAll(async () => {
    await app.close();
    await fs.rm(uploads, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  const token = () => new JwtService({ secret: SECRET }).sign({ sub: 'u1' });
  const post = (body: object) =>
    request(app.getHttpServer()).post(URL).set('Authorization', `Bearer ${token()}`).send(body);

  it('200 no envelope, na ordem do pedido, com a medida de quem dá para ler e o motivo de cada falha', async () => {
    const response = await post({ galleryImageIds: [CAN, GONE, ABSENT] });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: {
        items: [
          {
            galleryImageId: CAN,
            measure: {
              galleryImageId: CAN,
              box: { x: 0.292, y: 0.188, w: 0.416, h: 0.624 },
              background: 'plain',
              quantity: { value: 350, unit: 'ml' },
              packageType: 'lata',
            },
            error: null,
          },
          { galleryImageId: GONE, measure: null, error: 'PHOTO_UNREADABLE' },
          { galleryImageId: ABSENT, measure: null, error: 'PHOTO_NOT_FOUND' },
        ],
      },
    });
  });

  it.each([
    ['lista vazia', { galleryImageIds: [] }],
    ['corpo {}, que o pipe global não valida', {}],
    ['id que não é UUID', { galleryImageIds: ['lata'] }],
    ['campo a mais', { galleryImageIds: [CAN], force: true }],
  ])('400 BAD_REQUEST com %s, sem procurar nem medir foto', async (_name, body) => {
    gallery.findMany.mockClear();

    const response = await post(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(gallery.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['sem token', undefined],
    [
      'com token de outro segredo',
      `Bearer ${new JwtService({ secret: 'outro' }).sign({ sub: 'u1' })}`,
    ],
  ])('401 UNAUTHORIZED %s', async (_name, authorization) => {
    const call = request(app.getHttpServer()).post(URL);
    if (authorization) void call.set('Authorization', authorization);

    const response = await call.send({ galleryImageIds: [CAN] });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });
});
