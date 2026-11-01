import { TransientProviderError } from '../../../../shared/providers/provider-errors';
import { job, setup } from './spot-clip.fixture';

process.env.MC_FORMATS = 'spot';

describe('SpotClipService — submit, transitórios e reentrega', () => {
  it('R30/B2 resposta HTTP de erro do estúdio: o envio não foi aceito, a repetição reenvia (submitted=false)', async () => {
    const { service, cand, executionsSvc } = setup({ uploads: true });
    cand.submit.mockImplementationOnce(async (ctx: any) => {
      ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
      throw new TransientProviderError('HTTP 503');
    });
    await service.runRound(job);
    expect(executionsSvc.patch).toHaveBeenCalledWith(
      'e0',
      expect.objectContaining({ meta: expect.objectContaining({ submitted: false }) }),
    );
  });

  it('falha de rede (envio ambíguo): a marca `submitted` fica, para o fal nunca reenviar', async () => {
    const { service, cand, executionsSvc } = setup({ uploads: true });
    cand.submit.mockImplementationOnce(async (ctx: any) => {
      ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
      throw new TransientProviderError('Falha de rede: reset');
    });
    await service.runRound(job);
    expect(executionsSvc.patch).not.toHaveBeenCalledWith(
      'e0',
      expect.objectContaining({ meta: expect.objectContaining({ submitted: false }) }),
    );
  });

  it('R33 reentrega com URLs e leitura da entrada guardadas: nenhuma montagem (visão paga) nem novo upload', async () => {
    const roundInputs = {
      aspectRatio: '3:4',
      background: 'plain',
      side: 'left',
      checkedByVision: true,
    };
    const { service, inputs, provider, cand } = setup({
      uploads: true,
      executionMeta: { roundInputs },
    });
    await service.runRound(job);
    expect(inputs.build).not.toHaveBeenCalled();
    expect(provider.upload).not.toHaveBeenCalled();
    expect(cand.submit.mock.calls[0][1].aspectRatio).toBe('3:4');
  });

  it('R33 primeira entrega: guarda URLs e leitura da entrada na execução para a reentrega', async () => {
    const { service, executionsSvc } = setup();
    await service.runRound(job);
    expect(executionsSvc.patch).toHaveBeenCalledWith(
      'e0',
      expect.objectContaining({
        meta: expect.objectContaining({
          uploads: { imageUrl: 'i', audioUrl: 'a' },
          roundInputs: expect.objectContaining({ background: 'plain', side: 'right' }),
        }),
      }),
    );
  });
});
