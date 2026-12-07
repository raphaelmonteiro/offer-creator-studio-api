import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateFlyerProDocuments1767700000000 } from '../../../migrations/1767700000000-CreateFlyerProDocuments';
import { AddFlyerProDocumentThumbnail1768700000000 } from '../../../migrations/1768700000000-AddFlyerProDocumentThumbnail';
import { describeIfE2eDb, openE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  catalogOf,
  MIGRATION_INDEXES,
  MINIMAL_CLIENTS_SQL,
} from './flyer-pro-documents.catalog.testutil';
import {
  createOtherTables,
  Exec,
  indexesIn,
  insertDocumentRow,
} from './flyer-pro-documents.migration.testutil';

const THUMBNAIL_COLUMN = 'flyer_pro_documents.thumbnailUrl: character varying(512) null';

/**
 * A migration da miniatura roda num schema temporário do `chroma_x_e2e`, depois da M1, com um encarte já gravado. O `public`
 * do banco de e2e é montado pelas entidades e já tem a coluna: o schema temporário isola a migration. O `flyer_db` nunca
 * é tocado.
 */
describeIfE2eDb('migration da miniatura do encarte (schema temporário do banco de e2e)', () => {
  jest.setTimeout(120_000);
  let dataSource: DataSource;
  let runner: QueryRunner;
  const schema = `mig_flyer_pro_thumb_${process.pid}_${Date.now()}`;
  const m1 = new CreateFlyerProDocuments1767700000000();
  const migration = new AddFlyerProDocumentThumbnail1768700000000();
  const clientId = randomUUID();
  const documentId = randomUUID();

  const exec: Exec = (sql: string, params?: unknown[]) => runner.query(sql, params);
  const documentsNow = () => exec(`SELECT * FROM flyer_pro_documents`);
  const withoutColumn = (columns: string[]) => columns.filter((c) => c !== THUMBNAIL_COLUMN);

  beforeAll(async () => {
    dataSource = await openE2eDb();
    runner = dataSource.createQueryRunner();
    await runner.connect();
    await exec(`CREATE SCHEMA "${schema}"`);
    await exec(`SET search_path TO "${schema}"`);
    await exec(MINIMAL_CLIENTS_SQL);
    await exec(`INSERT INTO clients (id, name) VALUES ($1, 'Piccin')`, [clientId]);
    await createOtherTables(exec);
    await m1.up(runner);
    await insertDocumentRow(exec, clientId, documentId);
  });

  afterAll(async () => {
    await exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await exec(`SET search_path TO public`);
    await runner.release();
    await dataSource.destroy();
  });

  let before: Awaited<ReturnType<typeof catalogOf>>;
  let documentsBefore: Array<Record<string, unknown>>;

  it('sobe com o encarte já gravado: só a coluna varchar(512) nula e sem padrão, e a linha antiga fica com null', async () => {
    before = await catalogOf(runner, schema);
    documentsBefore = await documentsNow();
    expect(before.columns).not.toContain(THUMBNAIL_COLUMN);

    await migration.up(runner);

    const after = await catalogOf(runner, schema);
    expect(after.columns).toContain(THUMBNAIL_COLUMN);
    expect(withoutColumn(after.columns)).toEqual(before.columns);
    expect(after.constraints).toEqual(before.constraints);
    expect(after.indexes).toEqual(before.indexes);
    const [row] = await documentsNow();
    expect(row).toEqual({ ...documentsBefore[0], thumbnailUrl: null });
    for (const name of MIGRATION_INDEXES) expect(await indexesIn(exec, schema)).toContain(name);
  });

  it('sobe de novo com a miniatura gravada: sem erro e o valor continua lá', async () => {
    const url = `/uploads/flyer-pro/thumbnails/${documentId}.jpg?v=1765150000000`;
    await exec(`UPDATE flyer_pro_documents SET "thumbnailUrl" = $1 WHERE id = $2`, [
      url,
      documentId,
    ]);

    await migration.up(runner);

    const [row] = await documentsNow();
    expect(row.thumbnailUrl).toBe(url);
  });

  it('o limite é de 512 caracteres: 513 o banco recusa', async () => {
    await exec(`UPDATE flyer_pro_documents SET "thumbnailUrl" = $1 WHERE id = $2`, [
      'x'.repeat(512),
      documentId,
    ]);

    await expect(
      exec(`UPDATE flyer_pro_documents SET "thumbnailUrl" = $1 WHERE id = $2`, [
        'x'.repeat(513),
        documentId,
      ]),
    ).rejects.toThrow(/value too long/);
  });

  it('desce: só a coluna some, o resto do encarte fica como estava; descer de novo não dá erro', async () => {
    await migration.down(runner);
    await migration.down(runner);

    expect(await catalogOf(runner, schema)).toEqual(before);
    expect(await documentsNow()).toEqual(documentsBefore);
  });

  it('sobe de novo depois de descer: a coluna volta nula', async () => {
    await migration.up(runner);

    const [row] = await documentsNow();
    expect(row).toEqual({ ...documentsBefore[0], thumbnailUrl: null });
  });
});
