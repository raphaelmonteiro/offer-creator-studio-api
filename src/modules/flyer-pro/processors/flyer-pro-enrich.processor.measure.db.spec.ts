import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { productPhoto } from '../../../shared/image/product-photo.testutil';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import { inserirImagem } from '../../ai/ean/ean-test-db';
import { fakeConfig } from '../../ai/utils/openai-chat.testutil';
import { GalleryPhotoMeasureService } from '../../gallery/gallery-photo-measure.service';
import { MockFlyerProEnrich } from '../providers/flyer-pro-enrich.mock';
import { FlyerProImageSizeService } from '../services/flyer-pro-image-size.service';
import { FlyerProPhotoMeasureService } from '../services/flyer-pro-photo-measure.service';
import {
  itemRowsOf,
  jobRowOf,
  makeEnrichWorld,
  Row,
  useEnrichDb,
} from './flyer-pro-enrich.testutil';

/**
 * O job de fotos grava a medida da foto que aplica (change 71), com o processador, a fila registrada e o SQL reais; o
 * provedor é o simulado, com uma Galeria de uma foto só.
 */
const RUN = `job-medida-${randomUUID().slice(0, 8)}`;

describeIfE2eDb('processador do job: a medida da foto aplicada (banco de e2e)', () => {
  const db = useEnrichDb();
  let uploads: string;
  const photos: string[] = [];

  /** Uma foto na Galeria com o arquivo dado no disco. */
  const newPhoto = async (name: string, bytes: Buffer) => {
    const file = `${RUN}-${name}.png`;
    await fs.writeFile(path.join(uploads, 'gallery', file), bytes);
    const id = await inserirImagem(db.dataSource, file, {
      quantity: { unit: 'ml', value: 350 },
      packageType: 'lata',
    });
    photos.push(id);
    return { id, url: `http://test/uploads/gallery/${file}`, thumbnailUrl: null };
  };

  /** Roda a fase de fotos num encarte novo de 9 itens, com a foto dada como a única da Galeria do simulado. */
  const runWith = async (photo: { id: string; url: string; thumbnailUrl: null }) => {
    const port = new MockFlyerProEnrich(
      { first: async () => [photo] },
      { measure: async () => ({ width: 1000, height: 1000 }) },
      async () => undefined,
    );
    const config = fakeConfig({ UPLOAD_DEST: uploads, CDN_URL: 'http://test/uploads' });
    const measurer = new FlyerProPhotoMeasureService(
      new GalleryPhotoMeasureService(db.dataSource),
      new FlyerProImageSizeService(config),
    );
    const world = makeEnrichWorld(db.dataSource, { port, measurer });
    const { documentId } = await db.newDocument(9);
    const jobId = await db.start(world, documentId, { steps: ['image_match'] });
    await world.drain();
    expect((await jobRowOf(db.dataSource, jobId)).status).toBe('done');
    const rows: Row[] = await itemRowsOf(db.dataSource, documentId);
    return {
      applied: rows.filter((row) => row.imageStatus === 'applied'),
      others: rows.filter((row) => row.imageStatus !== 'applied'),
    };
  };

  beforeAll(async () => {
    uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'job-measure-'));
    await fs.mkdir(path.join(uploads, 'gallery'));
  });

  // Por caso, e não no `afterAll`: o do `useEnrichDb` roda antes e já fechou o banco.
  afterEach(async () => {
    await db.dataSource.query(`DELETE FROM gallery_images WHERE id = ANY($1::uuid[])`, [
      photos.splice(0),
    ]);
  });

  afterAll(async () => {
    await fs.rm(uploads, { recursive: true, force: true });
  });

  it('grava a medida nos itens que receberam a foto, e só neles', async () => {
    const photo = await newPhoto(
      'lata',
      await productPhoto({ product: { left: 300, top: 200, width: 400, height: 600 } }),
    );

    const { applied, others } = await runWith(photo);

    const measure = {
      galleryImageId: photo.id,
      box: { x: 0.292, y: 0.188, w: 0.416, h: 0.624 },
      background: 'plain',
      quantity: { value: 350, unit: 'ml' },
      packageType: 'lata',
    };
    expect(applied.length).toBeGreaterThan(0);
    expect(applied.map((row) => row.imageMeasure)).toEqual(applied.map(() => measure));
    expect(others.length).toBeGreaterThan(0);
    expect(others.map((row) => row.imageMeasure)).toEqual(others.map(() => null));
  });

  it('arquivo ilegível: a foto é aplicada mesmo assim, sem medida', async () => {
    const photo = await newPhoto('quebrada', Buffer.from('<html></html>'));

    const { applied } = await runWith(photo);

    expect(applied.length).toBeGreaterThan(0);
    expect(applied.map((row) => [row.galleryImageId, row.imageMeasure])).toEqual(
      applied.map(() => [photo.id, null]),
    );
  });
});
