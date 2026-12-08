import { ClientsHttpApp, createClientsHttpApp } from './clients.http.testutil';
import { cardItem, footerItem, headerItem } from './clients.testutil';

/** Fluxo HTTP com o guard JWT real, o pipe global real e o repositório em memória. */
describe('Clients cards (HTTP)', () => {
  let ctx: ClientsHttpApp;

  beforeAll(async () => {
    ctx = await createClientsHttpApp();
  });

  afterAll(() => ctx.app.close());

  const http = () => ctx.http();
  const auth = () => ctx.auth;
  const ids = (list: { id: string }[]) => list.map((c) => c.id);

  async function createClient(cnpj: string, extra: Record<string, unknown> = {}) {
    const res = await http()
      .post('/clients')
      .set('Authorization', auth())
      .send({ name: 'C', cnpj, ...extra })
      .expect(201);
    return res.body.id as string;
  }

  const patch = (id: string, body: Record<string, unknown>) =>
    http().patch(`/clients/${id}`).set('Authorization', auth()).send(body);
  const read = (id: string) => http().get(`/clients/${id}`).set('Authorization', auth());

  it('cria com 2 cards, lê na mesma ordem, atualiza só os cards e limpa; rodapés e cabeçalhos intactos', async () => {
    const created = await http()
      .post('/clients')
      .set('Authorization', auth())
      .send({
        name: 'C',
        cnpj: 'a1',
        footers: [footerItem('f1', 'R')],
        headers: [headerItem('h1', 'H')],
        cards: [cardItem('c1', 'A'), cardItem('c2', 'B')],
      })
      .expect(201);
    expect(ids(created.body.cards)).toEqual(['c1', 'c2']);

    const patched = await patch(created.body.id, { cards: [cardItem('c3', 'C')] }).expect(200);
    expect(ids(patched.body.cards)).toEqual(['c3']);
    expect(patched.body.footers).toHaveLength(1);
    expect(patched.body.headers).toHaveLength(1);

    const cleared = await patch(created.body.id, { cards: [] }).expect(200);
    expect(cleared.body.cards).toEqual([]);
    expect(cleared.body.headers).toHaveLength(1);
  });

  it('cards que não é lista: 400 e os cards ficam como estavam', async () => {
    const id = await createClient('a2', { cards: [cardItem('c1', 'A')] });
    await patch(id, { cards: 'abc' }).expect(400);
    await patch(id, { cards: { id: 'x' } }).expect(400);
    expect(ids((await read(id).expect(200)).body.cards)).toEqual(['c1']);
  });

  it('item que não é objeto: 400 e os cards ficam como estavam', async () => {
    const id = await createClient('a3', { cards: [cardItem('c1', 'A')] });
    await patch(id, { cards: [cardItem('c9', 'Z'), 'texto', 7, null] }).expect(400);
    expect(ids((await read(id).expect(200)).body.cards)).toEqual(['c1']);
  });

  it('401 sem token em POST, GET e PATCH com cards', async () => {
    await http().post('/clients').send({ name: 'F', cnpj: 'a4', cards: [] }).expect(401);
    await http().get('/clients/x').expect(401);
    await http()
      .patch('/clients/x')
      .send({ cards: [cardItem('c1', 'A')] })
      .expect(401);
  });

  it('cliente inexistente: 404 com o código CLIENT_NOT_FOUND', async () => {
    const res = await patch('nao-existe', { cards: [cardItem('c1', 'A')] }).expect(404);
    expect(res.body.error.code).toBe('CLIENT_NOT_FOUND');
  });

  it('null limpa na primeira gravação e no reenvio, e criar com null devolve vazio', async () => {
    const id = await createClient('a5', { cards: [cardItem('c1', 'A')] });
    expect((await patch(id, { cards: null }).expect(200)).body.cards).toBeNull();
    expect((await patch(id, { cards: null }).expect(200)).body.cards).toBeNull();
    const fromNull = await http()
      .post('/clients')
      .set('Authorization', auth())
      .send({ name: 'N', cnpj: 'a6', cards: null })
      .expect(201);
    expect(fromNull.body.cards).toBeNull();
  });

  it('CNPJ repetido com cards no corpo: 409 CNPJ_ALREADY_EXISTS', async () => {
    await createClient('a7');
    const res = await http()
      .post('/clients')
      .set('Authorization', auth())
      .send({ name: 'D', cnpj: 'a7', cards: [cardItem('c1', 'A')] })
      .expect(409);
    expect(res.body.error.code).toBe('CNPJ_ALREADY_EXISTS');
  });
});
