import { HttpException } from '@nestjs/common';
import { dto, fail, setup } from './spot-confirm.fixture';

process.env.MC_FORMATS = 'spot';
process.env.MC_PIPELINE_PROVIDER = 'mock';

const refusing = () =>
  jest.fn().mockRejectedValue(
    new HttpException(
      {
        code: 'RENDER_UNAVAILABLE',
        message: 'O worker não tem o necessário para renderizar o formato "spot": remotion',
        details: { format: 'spot', missing: ['remotion'] },
      },
      422,
    ),
  );

/** Spec render-preflight — requisito "Recusa antes do gasto", cenários da confirmação (D-4 (b)). */
describe('SpotConfirmService — o render do worker antes de cobrar', () => {
  it('confirmação recusada: 422 RENDER_UNAVAILABLE, nenhum crédito cobrado e nenhuma rodada de clipe aberta', async () => {
    const assertRender = refusing();
    const { service, state, queue, saved } = setup({ assertRender });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'RENDER_UNAVAILABLE',
    });
    expect(assertRender).toHaveBeenCalledWith('spot');
    expect(state.move).not.toHaveBeenCalled(); // é o move que grava `ownCredits` e abre a rodada
    expect(saved).toEqual([]); // nenhum candidato nem execução
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('a recusa vale também para a operação que cria a versão seguinte: nada é delegado', async () => {
    const { service, regions } = setup({
      assertRender: refusing(),
      quote: { operation: 'set_region' },
      version: { status: 'finalized', rounds: 1 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'RENDER_UNAVAILABLE',
    });
    expect(regions.setRegion).not.toHaveBeenCalled();
  });

  it('confirmação repetida de cotação já confirmada: devolve o replay sem consultar o render', async () => {
    const assertRender = refusing();
    const { service } = setup({ assertRender, quote: { confirmedAt: new Date() } });
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
    expect(assertRender).not.toHaveBeenCalled();
  });

  it('worker completo: a confirmação segue para a cobrança e consulta o render uma vez', async () => {
    const assertRender = jest.fn().mockResolvedValue(undefined);
    const { service, state, queue } = setup({ assertRender });
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: false });
    expect(assertRender).toHaveBeenCalledTimes(1);
    expect(state.move).toHaveBeenCalledTimes(1);
    expect(queue.publish).toHaveBeenCalledTimes(1);
  });

  it('cotação vencida segue 409 antes do render, e a revisão velha também', async () => {
    const assertRender = refusing();
    const expired = setup({ assertRender, quote: { expiresAt: new Date(Date.now() - 1) } });
    expect(await fail(expired.service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_QUOTE_EXPIRED',
    });
    const stale = setup({ assertRender, spot: { revision: 5 } });
    expect(await fail(stale.service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(assertRender).not.toHaveBeenCalled();
  });
});
