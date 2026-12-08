import { createClientsHttpApp, ClientsHttpApp } from './clients.http.testutil';
import { footerItem, headerItem } from './clients.testutil';

/** Fluxo base HTTP com o guard JWT real, o pipe global real e o repositório em memória. */
describe('Clients headers (HTTP)', () => {
  let ctx: ClientsHttpApp;

  beforeAll(async () => {
    ctx = await createClientsHttpApp();
  });

  afterAll(() => ctx.app.close());

  const http = () => ctx.http();
  const auth = () => ctx.auth;

  it('fluxo base: cria com headers, lê, atualiza só headers e limpa; rodapés intactos', async () => {
    const created = await http()
      .post('/clients')
      .set('Authorization', auth())
      .send({
        name: 'C',
        cnpj: '10',
        footers: [footerItem('f1', 'R')],
        headers: [headerItem('h1', 'A'), headerItem('h2', 'B')],
      })
      .expect(201);
    const id = created.body.id;
    expect(created.body.headers.map((h: { id: string }) => h.id)).toEqual(['h1', 'h2']);

    const patched = await http()
      .patch(`/clients/${id}`)
      .set('Authorization', auth())
      .send({ headers: [headerItem('h3', 'C')] })
      .expect(200);
    expect(patched.body.headers).toHaveLength(1);
    expect(patched.body.footers).toHaveLength(1);

    const read = await http().get(`/clients/${id}`).set('Authorization', auth()).expect(200);
    expect(read.body.headers[0].id).toBe('h3');

    const cleared = await http()
      .patch(`/clients/${id}`)
      .set('Authorization', auth())
      .send({ headers: [] })
      .expect(200);
    expect(cleared.body.headers).toEqual([]);
    expect(cleared.body.footers).toHaveLength(1);
  });

  it('401 sem token em POST, GET e PATCH', async () => {
    await http().post('/clients').send({ name: 'F', cnpj: '13', headers: [] }).expect(401);
    await http().get('/clients/x').expect(401);
    await http().patch('/clients/x').send({ headers: [] }).expect(401);
  });
});
