import {
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import { Cand, job, setup } from './spot-clip.fixture';

process.env.MC_FORMATS = 'spot';

describe('SpotClipService — rodada de clipes', () => {
  it('sobe imagem e áudio UMA vez, submete as 2 tomadas em série e fecha em in_review', async () => {
    const { service, provider, cand, moves, inputs } = setup();
    await service.runRound(job);
    expect(inputs.build).toHaveBeenCalledTimes(1);
    expect(provider.upload).toHaveBeenCalledTimes(1);
    expect(cand.submit.mock.calls.map((c: any[]) => c[0].candidate.idx)).toEqual([0, 1]);
    // o prompt do Hedra sai do preset, em inglês, com a variante da tomada
    expect(cand.submit.mock.calls[0][1].prompt).toContain('No text, no letters');
    expect(cand.submit.mock.calls[0][1].prompt).not.toBe(cand.submit.mock.calls[1][1].prompt);
    expect(cand.submit.mock.calls[0][1].uploads).toEqual({ imageUrl: 'i', audioUrl: 'a' });
    expect(moves).toEqual([expect.objectContaining({ from: 'generating', to: 'in_review' })]);
  });

  it('reentrega com URLs já gravadas na execução: não sobe de novo (mesmo corpo do submit)', async () => {
    const { service, provider, cand } = setup({ uploads: true });
    await service.runRound(job);
    expect(provider.upload).not.toHaveBeenCalled();
    expect(cand.submit.mock.calls[0][1].uploads).toEqual({ imageUrl: 'i', audioUrl: 'a' });
  });

  it('candidato que já tem providerRequestId não é submetido de novo (nunca cobra 2 vezes)', async () => {
    const candidates = [0, 1].map((idx) => ({
      id: `c${idx}`,
      versionId: 'v1',
      round: 0,
      idx,
      status: 'generating',
      providerRequestId: `job-${idx}`,
      engineKey: 'hedra_c3',
      executionId: `e${idx}`,
    }));
    const { service, cand, inputs } = setup({ candidates, uploads: true });
    await service.runRound(job);
    expect(cand.submit).not.toHaveBeenCalled();
    expect(inputs.build).not.toHaveBeenCalled();
    expect(cand.poll).toHaveBeenCalledTimes(2);
  });

  it('sem saldo na 1ª tomada: a 2ª nunca é submetida e a versão vai a needs_attention com o motivo (P-27)', async () => {
    const { service, cand, moves } = setup();
    cand.submit.mockRejectedValueOnce(new TerminalProviderError('402', 'quota'));
    await service.runRound(job);
    expect(cand.submit).toHaveBeenCalledTimes(1);
    expect(cand.failCandidate).toHaveBeenCalledTimes(2);
    expect(moves[0]).toMatchObject({ from: 'generating', to: 'needs_attention' });
    expect(moves[0].patch.failure).toMatchObject({ code: 'quota' });
  });

  it('prontas mas nenhuma escolhível (enquadramento reprovado nas duas): a rodada fecha em rejected', async () => {
    const { service, cand, moves } = setup();
    cand.poll.mockImplementation(async (ctx: { candidate: Cand }) => {
      ctx.candidate.status = 'ready';
      ctx.candidate.framing = { ok: false, reason: 'CROPPED_EDGE' };
      return 'ready';
    });
    await service.runRound(job);
    expect(moves.map((m) => [m.from, m.to])).toEqual([
      ['generating', 'in_review'],
      ['in_review', 'rejected'],
    ]);
  });

  it('1ª ok e 2ª falha de saldo: a rodada fecha em in_review com a tomada boa', async () => {
    const { service, cand, moves } = setup();
    cand.submit.mockImplementationOnce(async (ctx: any) => {
      ctx.candidate.status = 'generating';
      ctx.candidate.providerRequestId = 'job-0';
    });
    cand.submit.mockRejectedValueOnce(new TerminalProviderError('402', 'quota'));
    await service.runRound(job);
    expect(moves[0]).toMatchObject({ to: 'in_review' });
  });

  it('as duas falham por motivos diferentes: spot_candidates_failed com o texto do catálogo', async () => {
    const { service, cand, moves } = setup();
    cand.submit.mockRejectedValueOnce(new TerminalProviderError('x', 'provider_rejected'));
    cand.submit.mockRejectedValueOnce(new TerminalProviderError('y', 'content_policy'));
    await service.runRound(job);
    expect(moves[0].patch.failure).toMatchObject({
      code: 'spot_candidates_failed',
      action: 'refazer',
    });
    expect(moves[0].patch.failure.message).toMatch(/duas gravações/);
  });

  it('fornecedor fora do ar no submit: propaga para o job repetir, até 4 vezes; depois falha com provider_transient', async () => {
    const { service, cand, executionsSvc } = setup();
    cand.submit.mockRejectedValue(new TransientProviderError('503'));
    await expect(service.runRound(job)).rejects.toBeInstanceOf(TransientProviderError);
    expect(executionsSvc.patch).toHaveBeenCalledWith('e0', {
      meta: expect.objectContaining({ submitFailures: 1 }),
    });
  });

  it('enquanto há tomada em andamento: re-enfileira o poll com atraso e NÃO fecha a rodada', async () => {
    const { service, cand, queue, moves } = setup();
    cand.poll.mockResolvedValue('in_progress');
    await service.runRound(job);
    expect(moves).toEqual([]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      { kind: 'clip', spotId: 's1', versionId: 'v1', round: 0, poll: 1 },
      expect.objectContaining({ startAfterSeconds: 15, singletonKey: 'spot-clip:v1:0:p1' }),
    );
  });

  it('entrada não segura (texto na imagem): nada é submetido, as duas tomadas falham com o motivo da regra', async () => {
    const { service, cand, inputs, moves, refunds } = setup();
    const { SpotRuleError } = jest.requireActual('../domain/spot-errors');
    inputs.build.mockRejectedValue(new SpotRuleError('SPOT_MODEL_FACING_HAS_TEXT', 'texto'));
    await service.runRound(job);
    expect(cand.submit).not.toHaveBeenCalled();
    expect(cand.failCandidate).toHaveBeenCalledTimes(2);
    expect(moves[0].patch.failure).toMatchObject({ code: 'SPOT_MODEL_FACING_HAS_TEXT' });
    // D41: recusada antes de qualquer chamada paga, os créditos do confirm voltam
    expect(refunds.refundUnstartedRound).toHaveBeenCalledTimes(1);
  });

  it('versão que não está em generating (job duplicado/atrasado) é no-op', async () => {
    const { service, cand, provider } = setup({ versionStatus: 'in_review' });
    await service.runRound(job);
    expect(cand.submit).not.toHaveBeenCalled();
    expect(provider.upload).not.toHaveBeenCalled();
  });
});
