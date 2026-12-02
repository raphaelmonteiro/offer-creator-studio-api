import {
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import { Cand, job, setup } from './spot-clip.fixture';

process.env.MC_FORMATS = 'spot';

describe('SpotClipService — submit, transitórios e reentrega', () => {
  it('R52 Hedra, transitório (HTTP 503): reenvio idempotente (mesma chave), a repetição reenvia (submitted=false)', async () => {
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

  const falCandidates = (): Cand[] =>
    [0, 1].map((idx) => ({
      id: `c${idx}`,
      versionId: 'v1',
      round: 0,
      idx,
      status: 'pending',
      providerRequestId: null,
      engineKey: 'omnihuman_v2',
      executionId: `e${idx}`,
    }));

  it.each(['HTTP 502', 'HTTP 504', 'HTTP 429', 'Falha de rede: reset'])(
    'R52 fal, envio ambíguo (%s): fecha `failed` com submitted=true, sem reenvio nem retry, linha failed (não refused)',
    async (message) => {
      const { service, cand, executionsSvc, queue, ledger, candidates } = setup({
        uploads: true,
        candidates: falCandidates(),
      });
      cand.submit.mockImplementationOnce(async (ctx: any) => {
        ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
        throw new TransientProviderError(message);
      });
      await service.runRound(job);
      expect(queue.publish).not.toHaveBeenCalled();
      expect(executionsSvc.patch).not.toHaveBeenCalledWith(
        'e0',
        expect.objectContaining({ meta: expect.objectContaining({ submitted: false }) }),
      );
      expect(cand.failCandidate).toHaveBeenCalledWith(
        expect.objectContaining({ candidate: candidates[0] }),
        expect.objectContaining({ code: 'provider_response_lost' }),
      );
      expect(ledger.settlePaidCall).toHaveBeenCalledWith(
        'call',
        expect.objectContaining({ result: 'failed', failureCode: 'provider_response_lost' }),
      );
      expect(ledger.settlePaidCall).not.toHaveBeenCalledWith(
        'call',
        expect.objectContaining({ result: 'refused' }),
      );
    },
  );

  it.each([
    ['fal', 'omnihuman_v2'],
    ['Hedra', 'hedra_c3'],
  ])(
    'R52 %s, 402 (sem saldo): o status prova que nada foi enfileirado; submitted=false e a tomada pode sair de novo',
    async (_name, engineKey) => {
      const candidates = falCandidates().map((c) => ({ ...c, engineKey }));
      const { service, cand, executionsSvc, executions } = setup({ uploads: true, candidates });
      cand.submit.mockImplementationOnce(async (ctx: any) => {
        ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
        throw new TerminalProviderError('HTTP 402: sem saldo', 'quota');
      });
      await service.runRound(job);
      expect(executionsSvc.patch).toHaveBeenCalledWith(
        'e0',
        expect.objectContaining({ meta: expect.objectContaining({ submitted: false }) }),
      );
      expect((executions.get('e0')!.meta as Record<string, unknown>).submitted).toBe(false);
      expect(cand.failCandidate).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ code: 'quota' }),
      );
    },
  );

  it('R52 terminal que não prova recusa (ex.: resposta perdida) mantém submitted=true', async () => {
    const { service, cand, executionsSvc } = setup({ uploads: true });
    cand.submit.mockImplementationOnce(async (ctx: any) => {
      ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
      throw new TerminalProviderError('perdida', 'provider_response_lost');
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
