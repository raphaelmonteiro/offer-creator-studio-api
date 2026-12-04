import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import { fileExists } from './e2e-seed-scenes';
import { describeIfE2eDb, openE2eDb } from './e2e-test-db';
import { applySpotComposeSeed, SpotComposeSeed } from './spot-compose-seed.testutil';

/** Quantas linhas de cada tabela os ids da semente alcançam. */
async function rowsOf(dataSource: DataSource, seed: SpotComposeSeed) {
  const count = async (table: string, ids: string[]) =>
    Number(
      (
        await dataSource.query(`SELECT count(*) FROM "${table}" WHERE id = ANY($1::uuid[])`, [ids])
      )[0].count,
    );
  return {
    kits: await count(
      'mc_character_kits',
      seed.kits.map((kit) => kit.kitId),
    ),
    bibles: await count(
      'mc_character_bible_versions',
      seed.kits.map((kit) => kit.bibleVersionId),
    ),
    assets: await count(
      'animation_assets',
      seed.kits.flatMap((kit) => kit.assetIds),
    ),
    mascots: await count(
      'mascots',
      seed.kits.map((kit) => kit.mascotId),
    ),
    photos: await count(
      'gallery_images',
      seed.photos.map((photo) => photo.id),
    ),
    clients: await count(
      'clients',
      seed.clients.map((client) => client.id),
    ),
    stores: await count('client_stores', seed.ids.storeIds),
    users: await count('users', [seed.user.id]),
  };
}

describeIfE2eDb('Semente do Compor a peça (banco chroma_x_e2e)', () => {
  jest.setTimeout(180_000);
  let dataSource: DataSource;
  let dir: string;
  const suffix = `t${Date.now().toString(36)}`;
  let seed: SpotComposeSeed | undefined;

  beforeAll(async () => {
    dataSource = await openE2eDb();
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-compose-seed-'));
  });
  afterAll(async () => {
    await seed?.cleanup().catch(() => undefined);
    await dataSource?.destroy();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('roda duas vezes e deixa 3 kits, 12 fotos, 3 clientes e 1 loja, com os mesmos ids', async () => {
    const first = await applySpotComposeSeed(dataSource, { uploadsDir: dir, suffix });
    seed = first;
    const second = await applySpotComposeSeed(dataSource, { uploadsDir: dir, suffix });

    const idsOf = (applied: SpotComposeSeed) => ({
      kits: applied.kits.map((kit) => [
        kit.kitId,
        kit.bibleVersionId,
        kit.mascotId,
        ...kit.assetIds,
      ]),
      photos: applied.photos.map((photo) => photo.id),
      clients: applied.clients.map((client) => client.id),
      user: applied.user.id,
    });
    expect(idsOf(second)).toEqual(idsOf(first));
    expect(second.ids).toEqual(first.ids);
    expect(
      [
        second.ids.kitIds,
        second.ids.bibleVersionIds,
        second.ids.assetIds,
        second.ids.mascotIds,
        second.ids.photoIds,
        second.ids.clientIds,
        second.ids.storeIds,
      ].map((list) => list.length),
    ).toEqual([3, 3, 6, 3, 12, 3, 1]);
    expect(await rowsOf(dataSource, second)).toEqual({
      kits: 3,
      bibles: 3,
      assets: 6,
      mascots: 3,
      photos: 12,
      clients: 3,
      stores: 1,
      users: 1,
    });
  });

  it('kits estão aprovados, com a ficha aprovada, a vista mestre e a voz; o cliente com logo aponta para o PNG', async () => {
    const applied = seed as SpotComposeSeed;
    const kits = await dataSource.query(
      `SELECT k.status, k."identityAssetId", b.status AS "bibleStatus", b."masterViewAssetId", b."voiceId"
         FROM mc_character_kits k JOIN mc_character_bible_versions b ON b."kitId" = k.id
        WHERE k.id = ANY($1::uuid[]) ORDER BY k."createdAt"`,
      [applied.kits.map((kit) => kit.kitId)],
    );
    expect(kits).toHaveLength(3);
    for (const kit of kits) {
      expect(kit).toMatchObject({ status: 'approved', bibleStatus: 'approved' });
      expect(kit.identityAssetId).toBeTruthy();
      expect(kit.masterViewAssetId).toBeTruthy();
      expect(kit.voiceId).toBeTruthy();
    }
    expect(applied.photos.map((photo) => photo.name)).toEqual(
      expect.arrayContaining(['Papel Higiênico 12 rolos', 'Café Torrado 500g']),
    );
    const [withLogo, withoutLogo, square] = applied.clients;
    expect(withLogo.name.startsWith('Mercado Bom Preço')).toBe(true);
    expect(withLogo.logoUrl).toMatch(/spot-compose-seed\/bom-preco-logo.*\.png$/);
    expect(withoutLogo.logoUrl).toBeNull();
    expect(square.logoUrl).toMatch(/spot-compose-seed\/emporio-logo-quadrado.*\.png$/);
    expect(
      await fileExists(
        path.join(dir, 'spot-compose-seed', path.basename(withLogo.logoUrl as string)),
      ),
    ).toBe(true);
  });

  it('os clientes têm o endereço, o telefone e a loja da semente, e o quadrado tem logo 400 x 400', async () => {
    const applied = seed as SpotComposeSeed;
    const [bomPreco, padaria, square] = applied.clients;
    expect(
      [bomPreco, padaria, square].map(({ address, phoneFixed }) => [address, phoneFixed]),
    ).toEqual([
      ['Rua das Flores, 120 · Centro', '(11) 3333-4444'],
      [null, null],
      [null, null],
    ]);
    const stores = await dataSource.query(
      `SELECT id, "clientId", name, address, "phoneFixed", "phoneMobile" FROM client_stores WHERE "clientId" = ANY($1::uuid[])`,
      [applied.ids.clientIds],
    );
    expect(stores).toEqual([
      {
        id: applied.ids.storeIds[0],
        clientId: padaria.id,
        name: 'Loja Centro',
        address: 'Av. Brasil, 100',
        phoneFixed: null,
        phoneMobile: null,
      },
    ]);
    const size = await sharp(
      path.join(dir, 'spot-compose-seed', path.basename(square.logoUrl as string)),
    ).metadata();
    expect([size.width, size.height]).toEqual([400, 400]);
  });

  it('a limpeza apaga só pelos ids devolvidos, com os arquivos', async () => {
    const applied = seed as SpotComposeSeed;
    await applied.cleanup();
    expect(await rowsOf(dataSource, applied)).toEqual({
      kits: 0,
      bibles: 0,
      assets: 0,
      mascots: 0,
      photos: 0,
      clients: 0,
      stores: 0,
      users: 0,
    });
    expect(await fileExists(path.join(dir, 'spot-compose-seed'))).toBe(false);
    expect(await fileExists(path.join(dir, 'gallery', applied.photos[0].filename))).toBe(false);
  });
});
