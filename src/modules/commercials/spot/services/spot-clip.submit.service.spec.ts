import { TransientProviderError } from '../../../../shared/providers/provider-errors';
import { job, setup } from './spot-clip.fixture';

process.env.MC_FORMATS = 'spot';

describe('SpotClipService — submit, transitórios e reentrega', () => {
  it('R30 transitório do submit grava submitFailures SEM apagar a marca `submitted` do banco', async () => {
    const { service, cand, executionsSvc } = setup({ uploads: true });
    cand.submit.mockImplementationOnce(async (ctx: any) => {
      ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
      throw new TransientProviderError('503');
    });
    await expect(service.runRound(job)).rejects.toBeInstanceOf(TransientProviderError);
    expect(executionsSvc.patch).toHaveBeenCalledWith(
      'e0',
      expect.objectContaining({
        meta: expect.objectContaining({ submitted: true, submitFailures: 1 }),
      }),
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

  it('4ª falha transitória seguida: o candidato falha com provider_transient (sem mais tentativas)', async () => {
    const { service, cand, queue } = setup({ uploads: true, executionMeta: { submitFailures: 3 } });
    cand.submit.mockRejectedValue(new TransientProviderError('503'));
    await service.runRound(job);
    expect(cand.failCandidate.mock.calls[0][1]).toBeInstanceOf(TransientProviderError);
    expect(queue.publish).not.toHaveBeenCalled();
  });
});
