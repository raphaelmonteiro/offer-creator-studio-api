import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { productPhoto } from '../../../shared/image/product-photo.testutil';
import { describeIfE2eDb, openE2eDb } from '../../../shared/testing/e2e-test-db';
import { inserirImagem } from '../../ai/ean/ean-test-db';
import { fakeConfig } from '../../ai/utils/openai-chat.testutil';
import { GalleryPhotoMeasureService } from '../../gallery/gallery-photo-measure.service';
import { FlyerProImageSizeService } from './flyer-pro-image-size.service';
import { FlyerProPhotoMeasureService } from './flyer-pro-photo-measure.service';

/**
 * A medida guardada com a foto, com o SQL real no `chroma_x_e2e` (change 71). O banco é compartilhado: nome de arquivo
 * único por execução e as fotos apagadas pelo id (L-33).
 */
const RUN = `medida-${randomUUID().slice(0, 8)}`;
const CAN_BOX = { x: 0.292, y: 0.188, w: 0.416, h: 0.624 };

describeIfE2eDb('FlyerProPhotoMeasureService (SQL real)', () => {
  jest.setTimeout(120_000);
  let dataSource: DataSource;
  let uploads: string;
  let service: FlyerProPhotoMeasureService;
  let canFile: Buffer;
  const photos: string[] = [];

  const write = (name: string) => fs.writeFile(path.join(uploads, 'gallery', name), canFile);

  /** Uma foto na Galeria; o arquivo só vai para o disco quando pedido. */
  const newPhoto = async (name: string, quantity: object, onDisk = true): Promise<string> => {
    const file = `${RUN}-${name}.png`;
    if (onDisk) await write(file);
    const id = await inserirImagem(dataSource, file, { quantity, packageType: 'lata' });
    photos.push(id);
    return id;
  };

  const storedOf = async (id: string) =>
    (
      await dataSource.query(`SELECT measure, "updatedAt" FROM gallery_images WHERE id = $1`, [id])
    )[0];

  beforeAll(async () => {
    dataSource = await openE2eDb();
    uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-measure-db-'));
    await fs.mkdir(path.join(uploads, 'gallery'));
    canFile = await productPhoto({ product: { left: 300, top: 200, width: 400, height: 600 } });
    const config = fakeConfig({ UPLOAD_DEST: uploads, CDN_URL: 'http://test/uploads' });
    service = new FlyerProPhotoMeasureService(
      new GalleryPhotoMeasureService(dataSource),
      new FlyerProImageSizeService(config),
    );
  });

  afterAll(async () => {
    await dataSource.query(`DELETE FROM gallery_images WHERE id = ANY($1::uuid[])`, [photos]);
    await dataSource.destroy();
    await fs.rm(uploads, { recursive: true, force: true });
  });

  it('mede uma vez: grava a caixa e o fundo sem mexer no updatedAt, e a segunda vez não lê o arquivo', async () => {
    const id = await newPhoto('uma-vez', { unit: 'ml', value: 350 });
    const before = await storedOf(id);

    const first = await service.measure([id]);
    await fs.rm(path.join(uploads, 'gallery', `${RUN}-uma-vez.png`));

    expect(await service.measure([id])).toEqual(first);
    expect(first[0].measure).toEqual({
      galleryImageId: id,
      box: CAN_BOX,
      background: 'plain',
      quantity: { value: 350, unit: 'ml' },
      packageType: 'lata',
    });
    expect(await storedOf(id)).toEqual({
      measure: { box: CAN_BOX, background: 'plain' },
      updatedAt: before.updatedAt,
    });
  });

  it('dois pedidos ao mesmo tempo: a mesma caixa e uma medida só gravada', async () => {
    const id = await newPhoto('duas-vezes', { unit: 'ml', value: 350 });

    const [one, two] = await Promise.all([service.measure([id]), service.measure([id])]);

    expect(one).toEqual(two);
    expect((await storedOf(id)).measure).toEqual({ box: CAN_BOX, background: 'plain' });
  });

  it('com a medida já gravada por outro, a minha não passa por cima', async () => {
    const id = await newPhoto('primeira', { unit: 'ml', value: 350 });
    const gallery = new GalleryPhotoMeasureService(dataSource);
    const first = { box: { x: 0, y: 0, w: 1, h: 1 }, background: 'scene' as const };

    await gallery.keep(id, first);

    expect(await gallery.keep(id, { box: CAN_BOX, background: 'plain' })).toEqual(first);
  });

  it('arquivo ausente: nada gravado; com o arquivo de volta, a medida', async () => {
    const id = await newPhoto('sumida', { unit: 'ml', value: 350 }, false);

    expect((await service.measure([id]))[0].error).toBe('PHOTO_UNREADABLE');
    expect((await storedOf(id)).measure).toBeNull();

    await write(`${RUN}-sumida.png`);

    expect((await service.measure([id]))[0].measure?.box).toEqual(CAN_BOX);
  });

  it('quantidade corrigida de 300 g para 3 kg: a mesma caixa, com 3000 g', async () => {
    const id = await newPhoto('pesada', { unit: 'g', value: 300 });
    const [before] = await service.measure([id]);

    await dataSource.query(
      `UPDATE gallery_images SET metadata = jsonb_set(metadata, '{quantity}', $2::jsonb) WHERE id = $1`,
      [id, JSON.stringify({ unit: 'kg', value: 3 })],
    );
    const [after] = await service.measure([id]);

    expect(after.measure).toEqual({ ...before.measure, quantity: { value: 3000, unit: 'g' } });
  });

  it('id fora da Galeria é PHOTO_NOT_FOUND', async () => {
    const id = randomUUID();

    expect(await service.measure([id])).toEqual([
      { galleryImageId: id, measure: null, error: 'PHOTO_NOT_FOUND' },
    ]);
  });
});
