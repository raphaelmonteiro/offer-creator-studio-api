import { describeIfE2eDb } from '../../shared/testing/e2e-test-db';
import { useE2eHarness } from '../../shared/testing/e2e-harness';
import { FlyerProClientGuardService } from '../flyer-pro/services/flyer-pro-client-guard.service';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { cardItem } from './clients.testutil';

/**
 * Fluxo base dos cards do cliente (change 64-add-client-card-models) sobre o app de produção montado e o SQL real da
 * coluna jsonb: o que o servidor guarda é o que volta, com o conteúdo opaco intacto. As bordas de entrada ficam nos
 * specs de DTO e de serviço (`clients.cards.*.spec.ts`).
 */
describeIfE2eDb('Clientes: biblioteca de cards (e2e)', () => {
  const h = useE2eHarness({
    controllers: [ClientsController],
    providers: [ClientsService, FlyerProClientGuardService],
  });

  it('PATCH com 2 cards e GET devolvem os mesmos 2, na ordem e com a chave desconhecida do tema intacta', async () => {
    const id = h.seed.clientWithLibrary.id;
    const before = await h.get(`/clients/${id}`);
    expect(before.body.data.cards).toEqual([expect.objectContaining({ id: 'card-1' })]);

    const cards = [
      {
        ...cardItem('c-vermelho', 'Card Vermelho Piccin'),
        theme: { chaveNova: { fundo: [1, 2] } },
      },
      cardItem('c-amarelo', 'Card Promo Amarelo'),
    ];
    const patched = await h.patch(`/clients/${id}`, { cards });
    expect(patched.status).toBe(200);

    const read = await h.get(`/clients/${id}`);
    expect(read.status).toBe(200);
    expect(read.body.data.cards).toEqual(cards);
    expect(read.body.data.headers).toHaveLength(1);
    expect(read.body.data.footers).toHaveLength(2);
  });

  it('PATCH sem token: 401 e os cards seguem como estavam', async () => {
    const id = h.seed.clientWithLibrary.id;
    const before = (await h.get(`/clients/${id}`)).body.data.cards;

    const response = await h.http().patch(`/v1/clients/${id}`).send({ cards: [] });

    expect(response.status).toBe(401);
    expect((await h.get(`/clients/${id}`)).body.data.cards).toEqual(before);
  });
});
