import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateSpotComposeDrafts1768500000000 } from '../../../../migrations/1768500000000-CreateSpotComposeDrafts';
import { describeIfE2eDb, openE2eDb } from '../../../../shared/testing/e2e-test-db';
import { catalogOf } from '../../../flyer-pro/entities/flyer-pro-documents.catalog.testutil';

const TABLE = 'mc_spot_compose_drafts';

/** As 13 colunas como o catálogo as descreve, sem o padrão do `id` (a migration usa `gen_random_uuid()`, o TypeORM `uuid_generate_v4()`). */
const COLUMNS = [
  'mc_spot_compose_drafts.createdAt: timestamp with time zone not null default now()',
  'mc_spot_compose_drafts.creationKey: uuid not null',
  'mc_spot_compose_drafts.document: jsonb not null',
  'mc_spot_compose_drafts.format: character varying(8) not null',
  'mc_spot_compose_drafts.id: uuid not null',
  'mc_spot_compose_drafts.lastMutationId: uuid null',
  "mc_spot_compose_drafts.preset: character varying(16) not null default 'apresenta'::character varying",
  'mc_spot_compose_drafts.revision: integer not null default 1',
  'mc_spot_compose_drafts.spotId: uuid null',
  "mc_spot_compose_drafts.tier: character varying(10) not null default 'economico'::character varying",
  'mc_spot_compose_drafts.title: character varying(120) not null',
  'mc_spot_compose_drafts.updatedAt: timestamp with time zone not null default now()',
  'mc_spot_compose_drafts.userId: uuid not null',
];

const withoutIdDefault = (columns: string[]): string[] =>
  columns
    .map((column) =>
      column.replace(/^(mc_spot_compose_drafts\.id: uuid not null) default .*$/, '$1'),
    )
    .sort();

/**
 * A migration roda num schema temporário do `chroma_x_e2e` com um `users` e um `mc_spots` mínimos (o `public` do
 * banco de e2e é montado pelas entidades e já tem a tabela: o schema temporário isola a migration). O mesmo arquivo
 * compara a entidade, montada no `public`, com o que a migration cria. O `flyer_db` nunca é tocado.
 */
describeIfE2eDb('Rascunho do modo "Compor a peça" (migration e entidade, banco de e2e)', () => {
  jest.setTimeout(120_000);
  let dataSource: DataSource;
  let runner: QueryRunner;
  const schema = `mig_spot_compose_drafts_${process.pid}_${Date.now()}`;
  const migration = new CreateSpotComposeDrafts1768500000000();
  const userId = randomUUID();
  const spotId = randomUUID();

  const exec = (sql: string, params?: unknown[]) => runner.query(sql, params);
  const catalog = () => catalogOf(runner, schema, [TABLE]);
  const tables = async (): Promise<string[]> =>
    (
      await exec(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY 1`,
        [schema],
      )
    ).map((row: { table_name: string }) => row.table_name);
  const insertDraft = (fields: { user?: string; key?: string; spot?: string | null } = {}) =>
    exec(
      `INSERT INTO mc_spot_compose_drafts ("userId", title, format, document, "creationKey", "spotId")
       VALUES ($1, 'Ofertas', '9:16', '{}', $2, $3) RETURNING id`,
      [fields.user ?? userId, fields.key ?? randomUUID(), fields.spot ?? null],
    );

  beforeAll(async () => {
    dataSource = await openE2eDb();
    runner = dataSource.createQueryRunner();
    await runner.connect();
    await exec(`CREATE SCHEMA "${schema}"`);
    await exec(`SET search_path TO "${schema}"`);
    await exec(`CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
    await exec(`CREATE TABLE mc_spots (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
    await exec(`INSERT INTO users (id) VALUES ($1)`, [userId]);
    await exec(`INSERT INTO mc_spots (id) VALUES ($1)`, [spotId]);
  });

  afterAll(async () => {
    await exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await exec(`SET search_path TO public`);
    await runner.release();
    await dataSource.destroy();
  });

  let firstUp: Awaited<ReturnType<typeof catalog>>;

  it('sobe: a tabela de 13 colunas, as três chaves e os dois índices', async () => {
    expect(await tables()).toEqual(['mc_spots', 'users']);

    await migration.up(runner);
    firstUp = await catalog();

    expect(withoutIdDefault(firstUp.columns)).toEqual([...COLUMNS].sort());
    expect(firstUp.constraints).toEqual({
      PK_mc_spot_compose_drafts: 'PRIMARY KEY (id)',
      FK_mc_spot_compose_drafts_user:
        'FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE CASCADE',
      FK_mc_spot_compose_drafts_spot:
        'FOREIGN KEY ("spotId") REFERENCES mc_spots(id) ON DELETE SET NULL',
    });
    expect(Object.keys(firstUp.indexes).sort()).toEqual([
      'IDX_mc_spot_compose_drafts_user_updated',
      'PK_mc_spot_compose_drafts',
      'UQ_mc_spot_compose_drafts_creation_key',
    ]);
    expect(firstUp.indexes['UQ_mc_spot_compose_drafts_creation_key']).toMatch(
      /UNIQUE INDEX .* \("userId", "creationKey"\)$/,
    );
    expect(firstUp.indexes['IDX_mc_spot_compose_drafts_user_updated']).toMatch(
      /\("userId", "updatedAt"\)$/,
    );
  });

  it('padrões: id gerado, qualidade economico, gesto apresenta, revisão 1, datas preenchidas e o resto nulo', async () => {
    const [{ id }] = await insertDraft();

    const [row] = await exec(`SELECT * FROM mc_spot_compose_drafts WHERE id = $1`, [id]);

    expect(row).toMatchObject({
      tier: 'economico',
      preset: 'apresenta',
      revision: 1,
      lastMutationId: null,
      spotId: null,
    });
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('a mesma creationKey do mesmo usuário é recusada pelo índice único; a de outro usuário passa', async () => {
    const key = randomUUID();
    const other = randomUUID();
    await exec(`INSERT INTO users (id) VALUES ($1)`, [other]);
    await insertDraft({ key });

    await expect(insertDraft({ key })).rejects.toThrow(/UQ_mc_spot_compose_drafts_creation_key/);
    await expect(insertDraft({ user: other, key })).resolves.toHaveLength(1);
  });

  it('usuário que não existe e spot que não existe: o banco recusa pelas duas FKs', async () => {
    await expect(insertDraft({ user: randomUUID() })).rejects.toThrow(
      /FK_mc_spot_compose_drafts_user/,
    );
    await expect(insertDraft({ spot: randomUUID() })).rejects.toThrow(
      /FK_mc_spot_compose_drafts_spot/,
    );
  });

  it('apagar o spot zera o spotId e mantém o rascunho; apagar o usuário apaga os rascunhos dele', async () => {
    const author = randomUUID();
    const spot = randomUUID();
    await exec(`INSERT INTO users (id) VALUES ($1)`, [author]);
    await exec(`INSERT INTO mc_spots (id) VALUES ($1)`, [spot]);
    const [{ id }] = await insertDraft({ user: author, spot });

    await exec(`DELETE FROM mc_spots WHERE id = $1`, [spot]);
    const [kept] = await exec(`SELECT "spotId" FROM mc_spot_compose_drafts WHERE id = $1`, [id]);
    await exec(`DELETE FROM users WHERE id = $1`, [author]);
    const left = await exec(`SELECT id FROM mc_spot_compose_drafts WHERE id = $1`, [id]);

    expect(kept.spotId).toBeNull();
    expect(left).toEqual([]);
  });

  it('sobe de novo com rascunhos gravados: sem erro, o catálogo igual e as linhas lá', async () => {
    const before = await exec(`SELECT * FROM mc_spot_compose_drafts ORDER BY id`);

    await migration.up(runner);

    expect(await catalog()).toEqual(firstUp);
    expect(await exec(`SELECT * FROM mc_spot_compose_drafts ORDER BY id`)).toEqual(before);
    expect(before.length).toBeGreaterThan(0);
  });

  it('desce: a tabela e os dois índices somem, e users e mc_spots ficam como estavam; sobe de novo igual', async () => {
    await migration.down(runner);

    expect(await tables()).toEqual(['mc_spots', 'users']);
    expect(await exec(`SELECT id FROM users WHERE id = $1`, [userId])).toHaveLength(1);
    expect(await exec(`SELECT id FROM mc_spots WHERE id = $1`, [spotId])).toHaveLength(1);

    await migration.up(runner);
    expect(await catalog()).toEqual(firstUp);
  });

  it('a entidade, montada no public pelo synchronize, tem as mesmas colunas, chaves e índices da migration', async () => {
    const fromEntity = await catalogOf(dataSource, 'public', [TABLE]);

    expect(withoutIdDefault(fromEntity.columns)).toEqual(withoutIdDefault(firstUp.columns));
    expect(fromEntity.constraints).toEqual(firstUp.constraints);
    expect(fromEntity.indexes).toEqual(firstUp.indexes);
  });
});
