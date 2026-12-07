import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { describeIfE2eDb, openE2eDb } from '../../shared/testing/e2e-test-db';
import { inserirImagem } from '../ai/ean/ean-test-db';
import { ClientPreferredImagesService } from './client-preferred-images.service';
import { GalleryImage } from './entities/gallery-image.entity';
import { GalleryFolder } from './entities/gallery-folder.entity';
import { GalleryProductInfoService } from './gallery-product-info.service';
import { GalleryService } from './gallery.service';

/**
 * O SQL da Galeria de Produtos no banco descartável (`chroma_x_e2e`): o resumo de cada foto da página, os filtros
 * novos da lista (`ean`, `metadataStatus`, `clientId=any`), as contagens e o detalhe. O banco é compartilhado: nome
 * de arquivo único por execução, a lista filtrada pela busca desse nome, as contagens medidas como diferença numa
 * transação `REPEATABLE READ` e as fotos apagadas pelo id (L-33).
 */
const RUN = `gpi-${randomUUID().slice(0, 8)}`;

const QUAKER = {
  title: 'Aveia em Flocos',
  alternatives: [{ brand: 'Quaker', variant: null, subBrand: null }],
  quantity: { unit: 'g', value: 165 },
  packageType: 'caixa',
  ean: '7892840815752',
  eanStatus: 'resolved',
  category: { id: 122, path: ['Mercearia', 'Cereais matinais e granola'] },
  claims: ['Fonte de fibras'],
  warnings: ['sem revisão humana'],
};

describeIfE2eDb('GalleryProductInfoService e os filtros novos da lista', () => {
  let dataSource: DataSource;
  let info: GalleryProductInfoService;
  let gallery: GalleryService;
  const photos: string[] = [];

  beforeAll(async () => {
    dataSource = await openE2eDb();
    const preferred = new ClientPreferredImagesService(dataSource);
    info = new GalleryProductInfoService(dataSource, preferred);
    const none = null as never;
    gallery = new GalleryService(
      dataSource.getRepository(GalleryImage),
      dataSource.getRepository(GalleryFolder),
      dataSource,
      none,
      none,
      preferred,
    );
  });

  afterEach(async () => {
    const ids = photos.splice(0);
    if (ids.length) await dataSource.query(`DELETE FROM gallery_images WHERE id = ANY($1)`, [ids]);
  });

  afterAll(async () => dataSource?.destroy());

  async function addPhoto(
    name: string,
    metadata: Record<string, unknown>,
    status: string | null = 'ready',
    db: Pick<DataSource, 'query'> = dataSource,
  ): Promise<string> {
    const id = await inserirImagem(db as DataSource, `${name} ${RUN}.png`, metadata);
    await db.query(`UPDATE gallery_images SET metadata_status = $2 WHERE id = $1`, [id, status]);
    photos.push(id);
    return id;
  }

  async function listedIds(filters: Record<string, string>): Promise<string[]> {
    const page = await gallery.listImages({ page: 1, limit: 50, search: RUN, ...filters });
    return page.data.map((image) => image.id).sort();
  }

  it('anexa a cada foto da página o resumo lido do metadata, ou do nome do arquivo sem ele', async () => {
    const quaker = await addPhoto('Quaker - aveia em flocos 165g', QUAKER);
    const bare = await addPhoto('Tio Joao - arroz tipo 1', {}, null);
    await dataSource.query(`UPDATE gallery_images SET metadata = NULL WHERE id = $1`, [bare]);

    const page = await info.attachProducts(
      await gallery.listImages({ page: 1, limit: 50, search: RUN }),
    );
    const byId = new Map(page.data.map((image) => [image.id, image.product]));

    expect(byId.get(quaker)).toEqual({
      title: 'Aveia em Flocos',
      brand: 'Quaker',
      quantity: '165 g',
      packageType: 'caixa',
      ean: '7892840815752',
      eanStatus: 'resolved',
      category: 'Mercearia › Cereais matinais e granola',
    });
    expect(byId.get(bare)).toEqual({
      title: `arroz tipo 1 ${RUN}`,
      brand: 'Tio Joao',
      quantity: null,
      packageType: null,
      ean: null,
      eanStatus: null,
      category: null,
    });
  });

  it('filtra a lista por EAN presente ou ausente e pelo estado da leitura', async () => {
    const withEan = await addPhoto('com ean', { ean: '7894900027013' });
    const withoutEan = await addPhoto('sem ean', { ean: null }, 'pending');
    const failed = await addPhoto('falhou', {}, 'failed');

    expect(await listedIds({ ean: 'with' })).toEqual([withEan]);
    expect(await listedIds({ ean: 'without' })).toEqual([withoutEan, failed].sort());
    expect(await listedIds({ metadataStatus: 'pending' })).toEqual([withoutEan]);
    expect(await listedIds({ metadataStatus: 'failed' })).toEqual([failed]);
  });

  it('clientId=any devolve só as fotos com algum cliente marcado', async () => {
    const tagged = await addPhoto('marcada', {});
    await addPhoto('solta', {});
    const [client] = await dataSource.query(
      `INSERT INTO clients (name, cnpj) VALUES ($1, $2) RETURNING id`,
      [`Cliente ${RUN}`, `${Date.now()}`.slice(-14).padStart(14, '0')],
    );
    try {
      await dataSource.query(
        `INSERT INTO client_preferred_images (client_id, image_id) VALUES ($1, $2)`,
        [client.id, tagged],
      );
      expect(await listedIds({ clientId: 'any' })).toEqual([tagged]);
    } finally {
      await dataSource.query(`DELETE FROM client_preferred_images WHERE client_id = $1`, [
        client.id,
      ]);
      await dataSource.query(`DELETE FROM clients WHERE id = $1`, [client.id]);
    }
  });

  it('as contagens sobem pelas fotos novas em cada atalho', async () => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction('REPEATABLE READ');
    try {
      const inTx = new GalleryProductInfoService(runner as unknown as DataSource, null as never);
      const before = await inTx.counts();
      await addPhoto('conta a', { ean: null }, 'pending', runner);
      await addPhoto('conta b', { ean: '7894900027013' }, 'failed', runner);
      const after = await inTx.counts();
      expect({
        total: after.total - before.total,
        withoutEan: after.withoutEan - before.withoutEan,
        withClients: after.withClients - before.withClients,
        pending: after.pending - before.pending,
        failed: after.failed - before.failed,
        withoutFolder: after.withoutFolder - before.withoutFolder,
      }).toEqual({
        total: 2,
        withoutEan: 1,
        withClients: 0,
        pending: 1,
        failed: 1,
        withoutFolder: 2,
      });
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
      photos.splice(0);
    }
  });

  it('o detalhe traz o metadata inteiro, a pasta, o tamanho em número e o resumo', async () => {
    const id = await addPhoto('Quaker - aveia em flocos 165g', QUAKER);
    const [folder] = await dataSource.query(
      `INSERT INTO gallery_folders (name) VALUES ($1) RETURNING id`,
      [`Cereais ${RUN}`],
    );
    try {
      await dataSource.query(`UPDATE gallery_images SET "folderId" = $2 WHERE id = $1`, [
        id,
        folder.id,
      ]);
      const detail = await info.detail(id);
      expect(detail.metadata).toEqual(QUAKER);
      expect(detail.folder).toEqual({ id: folder.id, name: `Cereais ${RUN}` });
      expect(detail.size).toBe(1);
      expect(detail.metadataStatus).toBe('ready');
      expect(detail.clients).toEqual([]);
      expect(detail.product.title).toBe('Aveia em Flocos');
    } finally {
      await dataSource.query(`DELETE FROM gallery_images WHERE id = $1`, [id]);
      await dataSource.query(`DELETE FROM gallery_folders WHERE id = $1`, [folder.id]);
    }
  });

  it('o detalhe de um id que não existe é 404 GALLERY_IMAGE_NOT_FOUND', async () => {
    await expect(info.detail(randomUUID())).rejects.toMatchObject({
      response: { code: 'GALLERY_IMAGE_NOT_FOUND' },
    });
  });
});
