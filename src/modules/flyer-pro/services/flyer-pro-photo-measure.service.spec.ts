import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { productPhoto } from '../../../shared/image/product-photo.testutil';
import { fakeConfig } from '../../ai/utils/openai-chat.testutil';
import {
  GalleryPhotoMeasureService,
  GalleryPhotoRecord,
} from '../../gallery/gallery-photo-measure.service';
import { fakeGalleryPhotos, galleryPhotoRecord } from '../testing/flyer-pro-photo-measure.testutil';
import { FlyerProImageSizeService } from './flyer-pro-image-size.service';
import { FlyerProPhotoMeasureService } from './flyer-pro-photo-measure.service';

const CAN = '00000000-0000-4000-8000-00000000000a';
const BOTTLE = '00000000-0000-4000-8000-00000000000b';
const ABSENT = '00000000-0000-4000-8000-00000000000f';
const CAN_BOX = { x: 0.292, y: 0.188, w: 0.416, h: 0.624 };

describe('FlyerProPhotoMeasureService', () => {
  let uploads: string;
  let canFile: Buffer;

  const write = (name: string, bytes: Buffer) =>
    fs.writeFile(path.join(uploads, 'gallery', name), bytes);

  const serviceOf = (rows: GalleryPhotoRecord[]) => {
    const gallery = fakeGalleryPhotos(rows);
    const files = new FlyerProImageSizeService(fakeConfig({ UPLOAD_DEST: uploads }));
    const service = new FlyerProPhotoMeasureService(
      gallery as unknown as GalleryPhotoMeasureService,
      files,
    );
    return { service, gallery };
  };

  beforeAll(async () => {
    canFile = await productPhoto({ product: { left: 300, top: 200, width: 400, height: 600 } });
  });

  beforeEach(async () => {
    uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-measure-'));
    await fs.mkdir(path.join(uploads, 'gallery'));
    await write('can.png', canFile);
  });

  afterEach(async () => {
    await fs.rm(uploads, { recursive: true, force: true });
  });

  it('mede a foto e devolve a caixa com a quantidade e a embalagem da Galeria, guardando só a caixa e o fundo', async () => {
    const { service, gallery } = serviceOf([galleryPhotoRecord(CAN, 'can.png')]);

    expect(await service.measure([CAN])).toEqual([
      {
        galleryImageId: CAN,
        error: null,
        measure: {
          galleryImageId: CAN,
          box: CAN_BOX,
          background: 'plain',
          quantity: { value: 350, unit: 'ml' },
          packageType: 'lata',
        },
      },
    ]);
    expect(gallery.keep).toHaveBeenCalledWith(CAN, { box: CAN_BOX, background: 'plain' });
  });

  it('segunda vez: a medida guardada, sem ler o arquivo (que já saiu do disco) e sem gravar de novo', async () => {
    const { service, gallery } = serviceOf([galleryPhotoRecord(CAN, 'can.png')]);
    const first = await service.measure([CAN]);
    await fs.rm(path.join(uploads, 'gallery', 'can.png'));

    expect(await service.measure([CAN])).toEqual(first);
    expect(gallery.keep).toHaveBeenCalledTimes(1);
  });

  it('dois pedidos ao mesmo tempo: os dois recebem a mesma caixa e fica uma medida só', async () => {
    const { service, gallery } = serviceOf([galleryPhotoRecord(CAN, 'can.png')]);

    const [one, two] = await Promise.all([service.measure([CAN]), service.measure([CAN])]);

    expect(one).toEqual(two);
    expect(one[0].measure?.box).toEqual(CAN_BOX);
    expect(gallery.rows[0].measure).toEqual({ box: CAN_BOX, background: 'plain' });
  });

  it('arquivo ausente e depois de volta: PHOTO_UNREADABLE sem guardar a falha, e então a medida', async () => {
    const { service, gallery } = serviceOf([galleryPhotoRecord(BOTTLE, 'bottle.png')]);

    expect(await service.measure([BOTTLE])).toEqual([
      { galleryImageId: BOTTLE, measure: null, error: 'PHOTO_UNREADABLE' },
    ]);
    expect(gallery.keep).not.toHaveBeenCalled();

    await write('bottle.png', canFile);
    const [found] = await service.measure([BOTTLE]);

    expect(found.error).toBeNull();
    expect(gallery.rows[0].measure).toEqual({ box: CAN_BOX, background: 'plain' });
  });

  it('quantidade corrigida na Galeria de 300 g para 3 kg: a mesma caixa, com 3000 g', async () => {
    const { service, gallery } = serviceOf([
      galleryPhotoRecord(CAN, 'can.png', { quantity: { value: 300, unit: 'g' } }),
    ]);
    const [before] = await service.measure([CAN]);
    gallery.rows[0].quantity = { value: 3, unit: 'kg' };

    const [after] = await service.measure([CAN]);

    expect(before.measure?.quantity).toEqual({ value: 300, unit: 'g' });
    expect(after.measure?.quantity).toEqual({ value: 3000, unit: 'g' });
    expect(after.measure?.box).toEqual(before.measure?.box);
  });

  it('id repetido: duas entradas iguais, na ordem, medidas uma vez; o id volta como veio', async () => {
    const { service, gallery } = serviceOf([galleryPhotoRecord(CAN, 'can.png')]);
    const upper = CAN.toUpperCase();

    const [first, second] = await service.measure([CAN, upper]);

    expect(second).toEqual({ ...first, galleryImageId: upper });
    expect(second.measure?.galleryImageId).toBe(CAN);
    expect(gallery.findMany).toHaveBeenCalledWith([CAN]);
    expect(gallery.keep).toHaveBeenCalledTimes(1);
  });

  it('três fotos, a segunda sem arquivo, e uma fora da Galeria: cada uma com o seu resultado, na ordem', async () => {
    await write('other.png', canFile);
    const other = '00000000-0000-4000-8000-00000000000c';
    const { service } = serviceOf([
      galleryPhotoRecord(CAN, 'can.png'),
      galleryPhotoRecord(BOTTLE, 'bottle.png'),
      galleryPhotoRecord(other, 'other.png'),
    ]);

    const entries = await service.measure([CAN, BOTTLE, other, ABSENT]);

    expect(entries.map((entry) => [entry.galleryImageId, entry.error])).toEqual([
      [CAN, null],
      [BOTTLE, 'PHOTO_UNREADABLE'],
      [other, null],
      [ABSENT, 'PHOTO_NOT_FOUND'],
    ]);
    expect(entries[3].measure).toBeNull();
  });

  const ML_350 = { value: 350, unit: 'ml' };

  it.each([
    ['embalagem "desconhecido"', { packageType: 'desconhecido' }, ML_350],
    ['embalagem fora da lista', { packageType: 'saco' }, ML_350],
    ['metadados sem quantidade e sem embalagem', { quantity: null, packageType: null }, null],
  ])('%s: o campo volta null, nunca ausente', async (_name, metadata, quantity) => {
    const { service } = serviceOf([galleryPhotoRecord(CAN, 'can.png', metadata)]);

    const [{ measure }] = await service.measure([CAN]);

    expect(measure).toMatchObject({ quantity, packageType: null });
  });
});
