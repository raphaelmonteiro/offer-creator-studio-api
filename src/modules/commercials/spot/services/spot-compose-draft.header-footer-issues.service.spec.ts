import { COMPOSE_IDS, composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { saveBody, validateBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { USER } from './spot-compose-draft.testutil';

const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code);

describe('pendências do topo e do rodapé no rascunho (59)', () => {
  it('o logo sai do cadastro depois de salvo: a leitura responde 200 com SPOT_COMPOSE_CLIENT_NO_LOGO e não cria', async () => {
    const { service, clients, id, config } = await worldWithDraft();
    expect((await service.get(USER, id, config)).issues).toEqual([]);
    clients.get(COMPOSE_IDS.client)!.logoUrl = null;

    const read = await service.get(USER, id, config);

    expect(read.issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CLIENT_NO_LOGO',
        part: 2,
        blockId: COMPOSE_IDS.header,
        elementId: COMPOSE_IDS.logo,
        field: 'clientId',
      }),
    ]);
    expect(read.canCreate).toBe(false);
  });

  it('cliente apagado: só SPOT_COMPOSE_CLIENT_GONE na leitura', async () => {
    const { service, clients, id, config } = await worldWithDraft();
    clients.clear();

    expect(codes((await service.get(USER, id, config)).issues)).toEqual([
      'SPOT_COMPOSE_CLIENT_GONE',
    ]);
  });

  it('salvar com o slogan vazio devolve a pendência, e o reenvio do mesmo mutationId devolve a mesma, com replayed', async () => {
    const { saver, id, config } = await worldWithDraft();
    const body = saveBody({ mutationId: '7b1f3c52-6a0e-4f0b-9a41-0d6c2f6f8a10' }, (d) =>
      Object.assign(composeBlock(d, 'header').elements[1], { text: '' }),
    );

    const first = await saver.save(USER, id, body, config);
    const again = await saver.save(USER, id, body, config);

    expect(first.replayed).toBe(false);
    expect(again.replayed).toBe(true);
    for (const result of [first, again]) {
      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'SPOT_COMPOSE_TEXT_EMPTY',
          part: 2,
          elementId: COMPOSE_IDS.slogan,
          message: 'O slogan está vazio. Escreva o slogan ou esconda o slogan.',
        }),
      ]);
      expect(result.canCreate).toBe(false);
    }
  });

  it('o validate sem cliente traz SPOT_COMPOSE_LOGO_CLIENT_MISSING e não grava', async () => {
    const { service, row, config } = await worldWithDraft();
    const before = JSON.stringify(row);

    const result = await service.validate(
      USER,
      validateBody((d) => (d.clientId = null)),
      config,
    );

    expect(codes(result.issues)).toEqual(['SPOT_COMPOSE_LOGO_CLIENT_MISSING']);
    expect(JSON.stringify(row)).toBe(before);
  });
});
