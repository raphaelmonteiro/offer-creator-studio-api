import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateFlyerProDocuments1767700000000 } from '../../../migrations/1767700000000-CreateFlyerProDocuments';
import { AddPhotoMeasure1768900000000 } from '../../../migrations/1768900000000-AddPhotoMeasure';
import { describeIfE2eDb, openE2eDb } from '../../../shared/testing/e2e-test-db';
import { catalogOf, MINIMAL_CLIENTS_SQL } from './flyer-pro-documents.catalog.testutil';
import {
  createOtherTables,
  Exec,
  insertDocumentRow,
  insertItemRow,
} from './flyer-pro-documents.migration.testutil';

const TABLES = ['flyer_pro_items', 'gallery_images'];
const NEW_COLUMNS = [
  'flyer_pro_items.imageMeasure: jsonb null',
  'gallery_images.measure: jsonb null',
];

/**
 * A migration da medida da foto roda num schema temporário do `chroma_x_e2e`, depois da M1, com um item e uma foto já
 * gravados. A tabela da Galeria não vem de migration (nasce na subida do app): o spec cria uma mínima. O `flyer_db` nunca
 * é tocado.
 */
describeIfE2eDb('migration da medida da foto (schema temporário do banco de e2e)', () => {
  jest.setTimeout(120_000);
  let dataSource: DataSource;
  let runner: QueryRunner;
  const schema = `mig_flyer_pro_measure_${process.pid}_${Date.now()}`;
  const migration = new AddPhotoMeasure1768900000000();
  const clientId = randomUUID();
  const documentId = randomUUID();

  const exec: Exec = (sql: string, params?: unknown[]) => runner.query(sql, params);
  const rowsNow = async () => [
    await exec(`SELECT * FROM flyer_pro_items ORDER BY id`),
    await exec(`SELECT * FROM gallery_images ORDER BY id`),
  ];
  const catalogNow = () => catalogOf(runner, schema, TABLES);

  let before: Awaited<ReturnType<typeof catalogOf>>;
  let rowsBefore: Awaited<ReturnType<typeof rowsNow>>;

  beforeAll(async () => {
    dataSource = await openE2eDb();
    runner = dataSource.createQueryRunner();
    await runner.connect();
    await exec(`CREATE SCHEMA "${schema}"`);
    await exec(`SET search_path TO "${schema}"`);
    await exec(MINIMAL_CLIENTS_SQL);
    await exec(`INSERT INTO clients (id, name) VALUES ($1, 'Piccin')`, [clientId]);
    await createOtherTables(exec);
    await new CreateFlyerProDocuments1767700000000().up(runner);
    await insertDocumentRow(exec, clientId, documentId);
    await insertItemRow(exec, documentId);
    await exec(`CREATE TABLE gallery_images (id uuid PRIMARY KEY, url varchar NOT NULL)`);
    await exec(`INSERT INTO gallery_images (id, url) VALUES ($1, '/uploads/gallery/a.png')`, [
      randomUUID(),
    ]);
    before = await catalogNow();
    rowsBefore = await rowsNow();
  });

  afterAll(async () => {
    await exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await exec(`SET search_path TO public`);
    await runner.release();
    await dataSource.destroy();
  });

  const withNull = () => [
    [{ ...rowsBefore[0][0], imageMeasure: null }],
    [{ ...rowsBefore[1][0], measure: null }],
  ];

  it('sobe com dados: só as duas colunas jsonb nulas e sem padrão, e as linhas ficam como estavam', async () => {
    await migration.up(runner);

    const after = await catalogNow();
    expect([...after.columns].sort()).toEqual([...before.columns, ...NEW_COLUMNS].sort());
    expect(after.constraints).toEqual(before.constraints);
    expect(after.indexes).toEqual(before.indexes);
    expect(await rowsNow()).toEqual(withNull());
  });

  it('sobe de novo com a medida gravada: sem erro e o valor continua lá', async () => {
    await exec(`UPDATE gallery_images SET measure = '{"background":"plain"}'`);

    await migration.up(runner);

    expect(await exec(`SELECT measure FROM gallery_images`)).toEqual([
      { measure: { background: 'plain' } },
    ]);
  });

  it('desce: só as duas colunas somem, as linhas ficam como estavam; descer de novo não dá erro', async () => {
    await migration.down(runner);
    await migration.down(runner);

    expect(await catalogNow()).toEqual(before);
    expect(await rowsNow()).toEqual(rowsBefore);
  });

  it('sobe de novo depois de descer: as colunas voltam nulas', async () => {
    await migration.up(runner);

    expect(await rowsNow()).toEqual(withNull());
  });

  it('num banco sem a tabela da Galeria, sobe só a coluna do item, sem erro', async () => {
    await migration.down(runner);
    await exec(`DROP TABLE gallery_images`);

    await migration.up(runner);

    const added = (await catalogNow()).columns.filter((column) => NEW_COLUMNS.includes(column));
    expect(added).toEqual([NEW_COLUMNS[0]]);
  });
});
