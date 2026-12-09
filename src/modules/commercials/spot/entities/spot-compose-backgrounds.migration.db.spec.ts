import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateSpotComposeBackgrounds1768600000000 } from '../../../../migrations/1768600000000-CreateSpotComposeBackgrounds';
import { AddSpotComposeBackgroundParent1768700000000 } from '../../../../migrations/1768700000000-AddSpotComposeBackgroundParent';
import { describeIfE2eDb, openE2eDb } from '../../../../shared/testing/e2e-test-db';
import { catalogOf } from '../../../flyer-pro/entities/flyer-pro-documents.catalog.testutil';

const TABLE = 'mc_spot_compose_backgrounds';

/** As colunas como o catálogo as descreve, sem o padrão do `id` (a migration usa `gen_random_uuid()`, o TypeORM `uuid_generate_v4()`). */
const COLUMNS = [
  'mc_spot_compose_backgrounds.actualUsd: numeric null',
  'mc_spot_compose_backgrounds.createdAt: timestamp with time zone not null default now()',
  'mc_spot_compose_backgrounds.draftId: uuid not null',
  'mc_spot_compose_backgrounds.failureCode: character varying(40) null',
  'mc_spot_compose_backgrounds.finishedAt: timestamp with time zone null',
  'mc_spot_compose_backgrounds.format: character varying(8) not null',
  'mc_spot_compose_backgrounds.height: integer null',
  'mc_spot_compose_backgrounds.id: uuid not null',
  'mc_spot_compose_backgrounds.imageUrl: text null',
  'mc_spot_compose_backgrounds.ledgerCallId: uuid null',
  'mc_spot_compose_backgrounds.model: text null',
  'mc_spot_compose_backgrounds.paidCallStartedAt: timestamp with time zone null',
  'mc_spot_compose_backgrounds.prompt: character varying(300) not null',
  'mc_spot_compose_backgrounds.provider: character varying(12) null',
  'mc_spot_compose_backgrounds.requestKey: uuid not null',
  "mc_spot_compose_backgrounds.status: character varying(12) not null default 'generating'::character varying",
  'mc_spot_compose_backgrounds.thumbUrl: text null',
  'mc_spot_compose_backgrounds.userId: uuid not null',
  'mc_spot_compose_backgrounds.width: integer null',
  "mc_spot_compose_backgrounds.estimatedUsd: numeric not null default '0'::numeric",
];

const withoutIdDefault = (columns: string[]): string[] =>
  columns
    .map((column) =>
      column.replace(/^(mc_spot_compose_backgrounds\.id: uuid not null) default .*$/, '$1'),
    )
    .sort();

/**
 * A migration roda num schema temporário do `chroma_x_e2e` com um `users` e um `mc_spot_compose_drafts` mínimos (o
 * `public` do banco de e2e é montado pelas entidades e já tem a tabela: o schema temporário isola a migration). O mesmo
 * arquivo compara a entidade, montada no `public`, com o que a migration cria. O `flyer_db` nunca é tocado.
 */
describeIfE2eDb('Fundo por IA do modo "Compor a peça" (migration e entidade, banco de e2e)', () => {
  jest.setTimeout(120_000);
  let dataSource: DataSource;
  let runner: QueryRunner;
  const schema = `mig_spot_compose_backgrounds_${process.pid}_${Date.now()}`;
  const migration = new CreateSpotComposeBackgrounds1768600000000();
  const userId = randomUUID();
  const draftId = randomUUID();

  const exec = (sql: string, params?: unknown[]) => runner.query(sql, params);
  const catalog = () => catalogOf(runner, schema, [TABLE]);
  const tables = async (): Promise<string[]> =>
    (
      await exec(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY 1`,
        [schema],
      )
    ).map((row: { table_name: string }) => row.table_name);
  const insertBackground = (
    fields: { user?: string; draft?: string; key?: string; status?: string } = {},
  ) =>
    exec(
      `INSERT INTO mc_spot_compose_backgrounds ("userId", "draftId", "requestKey", format, prompt, status)
       VALUES ($1, $2, $3, '9:16', 'Raios de sol', COALESCE($4, 'generating')) RETURNING id`,
      [fields.user ?? userId, fields.draft ?? draftId, fields.key ?? randomUUID(), fields.status],
    );

  beforeAll(async () => {
    dataSource = await openE2eDb();
    runner = dataSource.createQueryRunner();
    await runner.connect();
    await exec(`CREATE SCHEMA "${schema}"`);
    await exec(`SET search_path TO "${schema}"`);
    await exec(`CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
    await exec(
      `CREATE TABLE mc_spot_compose_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`,
    );
    await exec(`INSERT INTO users (id) VALUES ($1)`, [userId]);
    await exec(`INSERT INTO mc_spot_compose_drafts (id) VALUES ($1)`, [draftId]);
  });

  afterAll(async () => {
    await exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await exec(`SET search_path TO public`);
    await runner.release();
    await dataSource.destroy();
  });

  let firstUp: Awaited<ReturnType<typeof catalog>>;

  it('sobe: a tabela de 20 colunas, a chave, o check, as duas chaves estrangeiras e os dois índices', async () => {
    expect(await tables()).toEqual(['mc_spot_compose_drafts', 'users']);

    await migration.up(runner);
    firstUp = await catalog();

    expect(withoutIdDefault(firstUp.columns)).toEqual(withoutIdDefault(COLUMNS));
    expect(firstUp.constraints).toEqual({
      PK_mc_spot_compose_backgrounds: 'PRIMARY KEY (id)',
      CHK_mc_spot_compose_backgrounds_status:
        "CHECK (((status)::text = ANY ((ARRAY['generating'::character varying, 'ready'::character varying, 'failed'::character varying])::text[])))",
      FK_mc_spot_compose_backgrounds_user:
        'FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE CASCADE',
      FK_mc_spot_compose_backgrounds_draft:
        'FOREIGN KEY ("draftId") REFERENCES mc_spot_compose_drafts(id) ON DELETE CASCADE',
    });
    expect(Object.keys(firstUp.indexes).sort()).toEqual([
      'IDX_mc_spot_compose_backgrounds_draft_created',
      'PK_mc_spot_compose_backgrounds',
      'UQ_mc_spot_compose_backgrounds_request_key',
    ]);
    expect(firstUp.indexes['UQ_mc_spot_compose_backgrounds_request_key']).toMatch(
      /UNIQUE INDEX .* \("draftId", "requestKey"\)$/,
    );
    expect(firstUp.indexes['IDX_mc_spot_compose_backgrounds_draft_created']).toMatch(
      /\("draftId", "createdAt"\)$/,
    );
  });

  it('padrões: id gerado, status generating, custo estimado 0, datas e o resto nulos', async () => {
    const [{ id }] = await insertBackground();

    const [row] = await exec(`SELECT * FROM mc_spot_compose_backgrounds WHERE id = $1`, [id]);

    expect(row).toMatchObject({
      status: 'generating',
      estimatedUsd: '0.000000',
      actualUsd: null,
      failureCode: null,
      imageUrl: null,
      thumbUrl: null,
      width: null,
      height: null,
      provider: null,
      model: null,
      paidCallStartedAt: null,
      ledgerCallId: null,
      finishedAt: null,
    });
    expect(row.createdAt).toBeInstanceOf(Date);
  });

  it('a mesma requestKey no mesmo rascunho é recusada pelo índice único; em outro rascunho passa', async () => {
    const key = randomUUID();
    const other = randomUUID();
    await exec(`INSERT INTO mc_spot_compose_drafts (id) VALUES ($1)`, [other]);
    await insertBackground({ key });

    await expect(insertBackground({ key })).rejects.toThrow(
      /UQ_mc_spot_compose_backgrounds_request_key/,
    );
    await expect(insertBackground({ draft: other, key })).resolves.toHaveLength(1);
  });

  it('status fora de generating, ready e failed é recusado pelo check; os três passam', async () => {
    await expect(insertBackground({ status: 'queued' })).rejects.toThrow(
      /CHK_mc_spot_compose_backgrounds_status/,
    );
    for (const status of ['generating', 'ready', 'failed']) {
      await expect(insertBackground({ status })).resolves.toHaveLength(1);
    }
  });

  it('usuário que não existe e rascunho que não existe: o banco recusa pelas duas FKs', async () => {
    await expect(insertBackground({ user: randomUUID() })).rejects.toThrow(
      /FK_mc_spot_compose_backgrounds_user/,
    );
    await expect(insertBackground({ draft: randomUUID() })).rejects.toThrow(
      /FK_mc_spot_compose_backgrounds_draft/,
    );
  });

  it('apagar o rascunho apaga as gerações dele; apagar o usuário apaga as dele', async () => {
    const author = randomUUID();
    const draft = randomUUID();
    const survivor = randomUUID();
    await exec(`INSERT INTO users (id) VALUES ($1)`, [author]);
    await exec(`INSERT INTO mc_spot_compose_drafts (id) VALUES ($1), ($2)`, [draft, survivor]);
    const [{ id: ofDraft }] = await insertBackground({ draft });
    const [{ id: ofAuthor }] = await insertBackground({ user: author, draft: survivor });

    await exec(`DELETE FROM mc_spot_compose_drafts WHERE id = $1`, [draft]);
    const afterDraft = await exec(`SELECT id FROM mc_spot_compose_backgrounds WHERE id = $1`, [
      ofDraft,
    ]);
    const keptForUser = await exec(`SELECT id FROM mc_spot_compose_backgrounds WHERE id = $1`, [
      ofAuthor,
    ]);
    await exec(`DELETE FROM users WHERE id = $1`, [author]);
    const afterUser = await exec(`SELECT id FROM mc_spot_compose_backgrounds WHERE id = $1`, [
      ofAuthor,
    ]);

    expect(afterDraft).toEqual([]);
    expect(keptForUser).toHaveLength(1);
    expect(afterUser).toEqual([]);
  });

  it('sobe de novo com gerações gravadas: sem erro, o catálogo igual e as linhas lá', async () => {
    const before = await exec(`SELECT * FROM mc_spot_compose_backgrounds ORDER BY id`);

    await migration.up(runner);

    expect(await catalog()).toEqual(firstUp);
    expect(await exec(`SELECT * FROM mc_spot_compose_backgrounds ORDER BY id`)).toEqual(before);
    expect(before.length).toBeGreaterThan(0);
  });

  it('desce: a tabela e os dois índices somem, e users e mc_spot_compose_drafts ficam como estavam; sobe de novo igual', async () => {
    await migration.down(runner);

    expect(await tables()).toEqual(['mc_spot_compose_drafts', 'users']);
    expect(await exec(`SELECT id FROM users WHERE id = $1`, [userId])).toHaveLength(1);
    expect(
      await exec(`SELECT id FROM mc_spot_compose_drafts WHERE id = $1`, [draftId]),
    ).toHaveLength(1);

    await migration.up(runner);
    expect(await catalog()).toEqual(firstUp);
  });

  it('a entidade, montada no public pelo synchronize, tem as mesmas colunas, chaves, check e índices das migrations', async () => {
    await new AddSpotComposeBackgroundParent1768700000000().up(runner);
    const migrated = await catalog();
    const fromEntity = await catalogOf(dataSource, 'public', [TABLE]);

    expect(withoutIdDefault(fromEntity.columns)).toEqual(withoutIdDefault(migrated.columns));
    expect(fromEntity.constraints).toEqual(migrated.constraints);
    expect(fromEntity.indexes).toEqual(migrated.indexes);
  });
});
