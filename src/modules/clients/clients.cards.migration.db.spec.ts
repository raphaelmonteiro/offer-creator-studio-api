import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { AddCardsLibraryToClients1768800000000 } from '../../migrations/1768800000000-AddCardsLibraryToClients';
import { describeIfE2eDb, openE2eDb } from '../../shared/testing/e2e-test-db';

/** As colunas do cadastro que a migration não pode tocar (as mesmas de `1767600000000-AddHeadersLibraryToClients`). */
const CLIENTS_SQL = `CREATE TABLE clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL,
  cnpj varchar NOT NULL UNIQUE,
  "logoUrl" varchar,
  footer jsonb,
  footers jsonb,
  headers jsonb
)`;
const CONTACTS_SQL = `CREATE TABLE client_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "clientId" uuid NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  name varchar NOT NULL
)`;
const CARDS_COLUMN = 'cards: jsonb null';

/**
 * A migration dos cards do cliente roda num schema temporário do `chroma_x_e2e`, com um cliente que já tem rodapés,
 * cabeçalhos e contato. O `public` do banco de e2e é montado pelas entidades e já tem a coluna: o schema temporário
 * isola a migration. O `flyer_db` nunca é tocado.
 */
describeIfE2eDb('migration dos cards do cliente (schema temporário do banco de e2e)', () => {
  jest.setTimeout(120_000);
  let dataSource: DataSource;
  let runner: QueryRunner;
  const schema = `mig_clients_cards_${process.pid}_${Date.now()}`;
  const migration = new AddCardsLibraryToClients1768800000000();
  const clientId = randomUUID();

  const exec = (sql: string, params?: unknown[]) => runner.query(sql, params);
  const clientsNow = () => exec(`SELECT * FROM clients ORDER BY cnpj`);
  const contactsNow = () => exec(`SELECT * FROM client_contacts`);
  const columnsOf = async (table: string): Promise<string[]> => {
    const rows: Array<{ column_name: string; data_type: string; is_nullable: string }> = await exec(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2 ORDER BY column_name`,
      [schema, table],
    );
    return rows.map(
      (r) => `${r.column_name}: ${r.data_type} ${r.is_nullable === 'YES' ? 'null' : 'not null'}`,
    );
  };
  const withoutCards = (columns: string[]) => columns.filter((c) => c !== CARDS_COLUMN);

  beforeAll(async () => {
    dataSource = await openE2eDb();
    runner = dataSource.createQueryRunner();
    await runner.connect();
    await exec(`CREATE SCHEMA "${schema}"`);
    await exec(`SET search_path TO "${schema}"`);
    await exec(CLIENTS_SQL);
    await exec(CONTACTS_SQL);
    await exec(
      `INSERT INTO clients (id, name, cnpj, footer, footers, headers) VALUES ($1, 'Piccin Supermercado', '12.345.678/0001-90', $2, $3, $4)`,
      [
        clientId,
        JSON.stringify({ id: 'f0' }),
        JSON.stringify([{ id: 'f1', name: 'Rodapé' }]),
        JSON.stringify([{ id: 'h1', name: 'Cabeçalho' }]),
      ],
    );
    await exec(`INSERT INTO client_contacts ("clientId", name) VALUES ($1, 'Ana')`, [clientId]);
  });

  afterAll(async () => {
    await exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await exec(`SET search_path TO public`);
    await runner.release();
    await dataSource.destroy();
  });

  let columnsBefore: string[];
  let clientsBefore: Array<Record<string, unknown>>;
  let contactsBefore: Array<Record<string, unknown>>;

  it('sobe com o cliente já gravado: só a coluna jsonb nula, nula nas linhas antigas, o resto igual', async () => {
    columnsBefore = await columnsOf('clients');
    clientsBefore = await clientsNow();
    contactsBefore = await contactsNow();
    expect(columnsBefore).not.toContain(CARDS_COLUMN);

    await migration.up(runner);

    const columnsAfter = await columnsOf('clients');
    expect(columnsAfter).toContain(CARDS_COLUMN);
    expect(withoutCards(columnsAfter)).toEqual(columnsBefore);
    expect(await clientsNow()).toEqual([{ ...clientsBefore[0], cards: null }]);
    expect(await contactsNow()).toEqual(contactsBefore);
    expect(await columnsOf('client_contacts')).toHaveLength(3);
  });

  it('sobe de novo com os cards gravados: sem erro e o valor continua lá', async () => {
    const cards = [{ id: 'c1', name: 'Card Promo Amarelo', theme: {}, fonts: {} }];
    await exec(`UPDATE clients SET cards = $1 WHERE id = $2`, [JSON.stringify(cards), clientId]);

    await migration.up(runner);

    const [row] = await clientsNow();
    expect(row.cards).toEqual(cards);
    expect(await columnsOf('clients')).toEqual([...columnsBefore, CARDS_COLUMN].sort());
  });

  it('desce: só a coluna some, o resto do cadastro fica como estava; descer de novo não dá erro', async () => {
    await migration.down(runner);
    await migration.down(runner);

    expect(await columnsOf('clients')).toEqual(columnsBefore);
    expect(await clientsNow()).toEqual(clientsBefore);
    expect(await contactsNow()).toEqual(contactsBefore);
  });

  it('sobe de novo depois de descer: a coluna volta nula', async () => {
    await migration.up(runner);

    expect(await clientsNow()).toEqual([{ ...clientsBefore[0], cards: null }]);
  });
});
