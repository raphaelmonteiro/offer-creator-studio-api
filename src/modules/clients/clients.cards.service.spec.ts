import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  baseClient,
  buildClientsService,
  cardItem,
  footerItem,
  headerItem,
} from './clients.testutil';

describe('ClientsService - biblioteca de cards (cards)', () => {
  it('cria com 2 cards e devolve os mesmos na mesma ordem, com rodapés e cabeçalhos como no pedido', async () => {
    const { service } = buildClientsService();
    const created = await service.create({
      ...baseClient('1'),
      footer: { legacy: true },
      footers: [footerItem('f1', 'Rodapé')],
      headers: [headerItem('h1', 'Cabeçalho')],
      cards: [cardItem('c1', 'Card Vermelho Piccin'), cardItem('c2', 'Card Promo Amarelo')],
    });
    expect(created.cards?.map((c) => c.name)).toEqual([
      'Card Vermelho Piccin',
      'Card Promo Amarelo',
    ]);
    const read = await service.findOne(created.id);
    expect(read.cards?.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(read.footers).toHaveLength(1);
    expect(read.headers).toHaveLength(1);
    expect(read.footer).toEqual({ legacy: true });
  });

  it('atualiza só os cards sem tocar rodapés, cabeçalhos, contatos e lojas', async () => {
    const { service } = buildClientsService();
    const created = await service.create({
      ...baseClient('2'),
      footers: [footerItem('f1', 'Rodapé')],
      headers: [headerItem('h1', 'Cabeçalho')],
      contacts: [{ name: 'Ana' }] as never,
    });
    const updated = await service.update(created.id, { cards: [cardItem('c1', 'Novo')] });
    expect(updated.cards).toHaveLength(1);
    expect(updated.footers?.map((f) => f.id)).toEqual(['f1']);
    expect(updated.headers?.map((h) => h.id)).toEqual(['h1']);
    expect(updated.name).toBe('Cliente');
    expect(updated.contacts).toEqual(created.contacts);
    expect(updated.stores).toEqual(created.stores);
  });

  it('cards ausente no PATCH não apaga os cards e mantém a ordem', async () => {
    const { service } = buildClientsService();
    const created = await service.create({
      ...baseClient('3'),
      cards: [cardItem('c1', 'A'), cardItem('c2', 'B')],
    });
    const updated = await service.update(created.id, { name: 'Outro nome' });
    expect(updated.name).toBe('Outro nome');
    expect(updated.cards?.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect((await service.findOne(created.id)).cards?.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('cria sem cards: fica nulo (lido como lista vazia)', async () => {
    const { service } = buildClientsService();
    expect((await service.create(baseClient('4'))).cards).toBeNull();
  });

  it('cliente antigo, com a coluna nula, lê sem erro', async () => {
    const { service, repo } = buildClientsService();
    await repo.save({ id: 'old', name: 'Antigo', cnpj: '5', cards: null } as never);
    expect((await service.findOne('old')).cards).toBeNull();
  });

  it('o conteúdo do card é opaco: a chave que o servidor não conhece volta intacta', async () => {
    const { service } = buildClientsService();
    const created = await service.create({ ...baseClient('6') });
    const card = { ...cardItem('c1', 'A'), theme: { chaveNova: { fundo: [1, 2, 3] } } };
    await service.update(created.id, { cards: [card] });
    expect((await service.findOne(created.id)).cards).toEqual([card]);
  });

  it('o mesmo PATCH duas vezes substitui a lista, não a soma', async () => {
    const { service } = buildClientsService();
    const created = await service.create({
      ...baseClient('7'),
      cards: [cardItem('c1', 'A'), cardItem('c2', 'B')],
    });
    const cards = [cardItem('c3', 'C'), cardItem('c4', 'D'), cardItem('c5', 'E')];
    await service.update(created.id, { cards });
    await service.update(created.id, { cards });
    expect((await service.findOne(created.id)).cards?.map((c) => c.id)).toEqual(['c3', 'c4', 'c5']);
  });

  it('[] limpa os cards e deixa rodapés e cabeçalhos como estavam', async () => {
    const { service } = buildClientsService();
    const created = await service.create({
      ...baseClient('8'),
      footers: [footerItem('f1', 'R')],
      headers: [headerItem('h1', 'H')],
      cards: [cardItem('c1', 'A'), cardItem('c2', 'B')],
    });
    const cleared = await service.update(created.id, { cards: [] });
    expect(cleared.cards).toEqual([]);
    expect(cleared.footers).toHaveLength(1);
    expect(cleared.headers).toHaveLength(1);
  });

  it('null limpa os cards na primeira gravação e no reenvio do mesmo corpo, sem erro', async () => {
    const { service } = buildClientsService();
    const created = await service.create({
      ...baseClient('9'),
      cards: [cardItem('c1', 'A'), cardItem('c2', 'B')],
    });
    expect((await service.update(created.id, { cards: null })).cards).toBeNull();
    expect((await service.update(created.id, { cards: null })).cards).toBeNull();
    expect((await service.findOne(created.id)).cards).toBeNull();
  });

  it('cria com cards null: a leitura seguinte vem vazia', async () => {
    const { service } = buildClientsService();
    const created = await service.create({ ...baseClient('10'), cards: null });
    expect(created.cards).toBeNull();
    expect((await service.findOne(created.id)).cards).toBeNull();
  });

  it('cliente inexistente: 404 CLIENT_NOT_FOUND e nada gravado', async () => {
    const { service, repo } = buildClientsService();
    const failure = await service
      .update('nao-existe', { cards: [cardItem('c1', 'A')] })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(NotFoundException);
    expect((failure as NotFoundException).getResponse()).toMatchObject({
      code: 'CLIENT_NOT_FOUND',
    });
    expect(repo.rows.size).toBe(0);
  });

  it('CNPJ repetido com cards no corpo: 409 CNPJ_ALREADY_EXISTS e nenhum cliente novo', async () => {
    const { service, repo } = buildClientsService();
    await service.create(baseClient('12.345.678/0001-90'));
    const failure = await service
      .create({ ...baseClient('12.345.678/0001-90'), cards: [cardItem('c1', 'A')] })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ConflictException);
    expect((failure as ConflictException).getResponse()).toMatchObject({
      code: 'CNPJ_ALREADY_EXISTS',
    });
    expect(repo.rows.size).toBe(1);
  });

  it('excluir o cliente leva os cards junto', async () => {
    const { service, repo } = buildClientsService();
    const created = await service.create({
      ...baseClient('13'),
      cards: [cardItem('c1', 'A'), cardItem('c2', 'B')],
    });
    await service.remove(created.id);
    expect(repo.rows.has(created.id)).toBe(false);
    await expect(service.findOne(created.id)).rejects.toBeInstanceOf(NotFoundException);
  });
});
