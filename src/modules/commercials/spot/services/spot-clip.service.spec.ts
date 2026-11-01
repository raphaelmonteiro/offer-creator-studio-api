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
    expect(moves[0].patch.failure).toMatchObject({ code: 'quota', retryAvailable: true });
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

  it('fornecedor fora do ar no submit: nunca propaga ao pg-boss; repete o job com atraso 15/30/60 s', async () => {
    const { service, cand, queue, moves } = setup();
    cand.submit.mockRejectedValue(new TransientProviderError('HTTP 503'));
    for (const [run, delay] of [
      [1, 15],
      [2, 30],
      [3, 60],
    ]) {
      queue.publish.mockClear();
      await service.runRound({ ...job, attempt: run === 1 ? undefined : run });
      expect(queue.publish).toHaveBeenCalledWith(
        'mc.spot',
        { ...job, kind: 'clip', attempt: run + 1 },
        expect.objectContaining({ startAfterSeconds: delay }),
      );
    }
    expect(moves).toEqual([]);
    expect(cand.failCandidate).not.toHaveBeenCalled();
  });

  it('B2: na 4ª execução as duas tomadas falham com provider_transient, a versão vai a needs_attention (a linha fica failed: o D46 não estorna sem prova de recusa)', async () => {
    const { service, cand, moves, queue, refunds, ledger } = setup();
    cand.submit.mockRejectedValue(new TransientProviderError('HTTP 503'));
    await service.runRound({ ...job, attempt: 4 });
    expect(queue.publish).not.toHaveBeenCalled();
    expect(cand.failCandidate).toHaveBeenCalledTimes(2);
    expect(moves).toEqual([expect.objectContaining({ from: 'generating', to: 'needs_attention' })]);
    expect(moves[0].patch.failure).toMatchObject({ code: 'provider_transient' });
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'failed', failureCode: 'provider_transient' }),
    );
    expect(refunds.refundUnstartedRound).toHaveBeenCalledTimes(1);
  });

  it('D48 Hedra: 4 execuções só com 5xx ambíguo fecham `failed` com submitted=true (sem refused, sem retry)', async () => {
    const { service, cand, ledger, executions, moves } = setup({ uploads: true });
    cand.submit.mockImplementation(async (ctx: any) => {
      ctx.execution.meta = { ...ctx.execution.meta, submitted: true };
      throw new TransientProviderError('HTTP 503');
    });
    await service.runRound({ ...job, attempt: 4 });
    // D49: nenhuma tomada reenfileirável → o `retry` responderia 422
    expect(moves[0].patch.failure).toMatchObject({ retryAvailable: false });
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'failed', failureCode: 'provider_transient' }),
    );
    expect(ledger.settlePaidCall).not.toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'refused' }),
    );
    expect((executions.get('e0')!.meta as Record<string, unknown>).submitted).toBe(true);
  });

  it('B2: A no estúdio e B fora do ar na 4ª execução: só B falha; A segue sendo acompanhada', async () => {
    const { service, cand, moves, queue } = setup();
    cand.submit.mockImplementationOnce(async (ctx: any) => {
      ctx.candidate.status = 'generating';
      ctx.candidate.providerRequestId = 'job-0';
    });
    cand.submit.mockRejectedValueOnce(new TransientProviderError('HTTP 503'));
    cand.poll.mockResolvedValue('in_progress');
    await service.runRound({ ...job, attempt: 4 });
    expect(cand.failCandidate).toHaveBeenCalledTimes(1);
    expect(cand.failCandidate.mock.calls[0][0].candidate.idx).toBe(1);
    expect(moves).toEqual([]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      expect.objectContaining({ kind: 'clip', poll: 1 }),
      expect.anything(),
    );
  });

  it('B2: poll que falha 4 vezes fecha também a tomada que estava no estúdio (nenhuma running sem job)', async () => {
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
    const { service, cand, moves, ledger } = setup({ candidates, uploads: true });
    cand.poll.mockRejectedValue(new TransientProviderError('HTTP 503'));
    await service.runRound({ ...job, poll: 3, attempt: 4 });
    expect(cand.failCandidate).toHaveBeenCalledTimes(2);
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'failed' }),
    );
    expect(moves[0]).toMatchObject({ from: 'generating', to: 'needs_attention' });
  });

  it('D46: rodada sem tomada pronta pede o estorno (quota do fornecedor incluída)', async () => {
    const { service, cand, refunds } = setup();
    cand.submit.mockRejectedValueOnce(new TerminalProviderError('402', 'quota'));
    await service.runRound(job);
    expect(refunds.refundUnstartedRound).toHaveBeenCalledTimes(1);
  });

  it('R54: o estorno roda DENTRO da transação que fecha a rodada (mesmo manager)', async () => {
    const { service, cand, refunds } = setup();
    cand.submit.mockRejectedValue(new TerminalProviderError('402', 'quota'));
    await service.runRound(job);
    expect(refunds.refundUnstartedRound).toHaveBeenCalledWith(
      expect.objectContaining({ manager: expect.anything() }),
    );
  });

  it('rodada com tomada pronta não pede estorno', async () => {
    const { service, refunds } = setup();
    await service.runRound(job);
    expect(refunds.refundUnstartedRound).not.toHaveBeenCalled();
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
