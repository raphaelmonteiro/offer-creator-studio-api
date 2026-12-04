import {
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import { SpotClipFailedError } from '../domain/spot-clip-provider';
import { SpotEngineMock } from './spot-engine-mock';
import { input, setup } from './spot-clip-candidate.testutil';
import { idempotencyKeyFor } from './spot-clip-asset';

jest.mock('./spot-clip-mock', () => ({
  mockClipBuffer: jest.fn(async () => Buffer.from('mp4')),
}));
jest.mock('./spot-clip-download', () => ({
  downloadClip: jest.fn(async () => Buffer.from('mp4-real')),
}));

describe('SpotClipCandidateService', () => {
  it('submit: abre a linha do clipe ANTES (estimada, com cotação), manda Idempotency-Key e grava o id do job', async () => {
    const { service, ctx, ledger, mock, updates } = setup();
    await service.submit(ctx, input);
    expect(ledger.recordPaidCall).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'clip',
        provider: 'hedra',
        model: 'hedra-character-3',
        estimatedUsd: expect.closeTo(0.05 * 18.181, 6),
        links: expect.objectContaining({ candidateId: 'c0', executionId: 'e0', quoteId: 'q1' }),
      }),
    );
    expect(mock.submits[0]).toMatchObject({
      idempotencyKey: 'spot-e0',
      prompt: 'p',
      aspectRatio: '3:4',
      resolution: '720p',
    });
    expect(ledger.attachRequestId).toHaveBeenCalledWith('call-1', 'mock-hedra_c3-1');
    expect(updates[0]).toMatchObject({
      status: 'generating',
      providerRequestId: 'mock-hedra_c3-1',
    });
  });

  it('pré-cheque: saldo menor que o custo → linha refused (custo 0) e quota, sem submit', async () => {
    const { service, ctx, settles, mock } = setup({ balance: 0.1 });
    await expect(service.submit(ctx, input)).rejects.toMatchObject({ code: 'quota' });
    expect(mock.submits).toHaveLength(0);
    expect(settles[0].settle).toMatchObject({ result: 'refused', failureCode: 'quota' });
  });

  it('recusa terminal do fornecedor (sem saldo no submit) fecha a mesma linha como refused', async () => {
    const { service, ctx, settles } = setup();
    ctx.provider = new SpotEngineMock('hedra_c3', 'quota');
    await expect(service.submit(ctx, input)).rejects.toMatchObject({ code: 'quota' });
    expect(settles[0].settle).toMatchObject({ result: 'refused' });
  });

  it('R52 recusa 4xx definitiva (422) fecha a linha como refused; 5xx ambíguo não passa por aqui', async () => {
    const { service, ctx, mock, settles } = setup();
    jest
      .spyOn(mock, 'submit')
      .mockRejectedValue(new TerminalProviderError('HTTP 422: conteúdo', 'content_policy'));
    await expect(service.submit(ctx, input)).rejects.toMatchObject({ code: 'content_policy' });
    expect(settles[0].settle).toMatchObject({ result: 'refused', failureCode: 'content_policy' });
  });

  it('fal: submit que pode ter saído e não gravou o id NÃO é reenviado (provider_response_lost)', async () => {
    const { service, ctx, mock } = setup({ provider: 'fal', meta: { submitted: true } });
    await expect(service.submit(ctx, input)).rejects.toMatchObject({
      code: 'provider_response_lost',
    });
    expect(mock.submits).toHaveLength(0);
  });

  it('R30 fal: transitório no submit mantém a marca `submitted` (memória e banco) e a reentrega NUNCA reenvia', async () => {
    const { service, ctx, mock, executions } = setup({ provider: 'fal' });
    const submit = jest.spyOn(mock, 'submit').mockRejectedValue(new TransientProviderError('503'));
    await expect(service.submit(ctx, input)).rejects.toBeInstanceOf(TransientProviderError);
    expect((ctx.execution.meta as Record<string, unknown>).submitted).toBe(true);
    expect(executions.patch).toHaveBeenCalledWith(
      'e0',
      expect.objectContaining({ meta: expect.objectContaining({ submitted: true }) }),
    );
    // o que o clip.service grava depois (submitFailures) parte do meta em memória e mantém a marca
    ctx.execution.meta = { ...ctx.execution.meta, submitFailures: 1 };
    await expect(service.submit(ctx, input)).rejects.toMatchObject({
      code: 'provider_response_lost',
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('chave de idempotência: sempre a mesma por execução, sem sufixo por tentativa', () => {
    expect(idempotencyKeyFor({ id: 'e0' })).toBe('spot-e0');
    expect(idempotencyKeyFor({ id: 'e0', attempt: 3 } as { id: string })).toBe('spot-e0');
  });

  it('Hedra: o mesmo cenário reenvia com a mesma chave (a Hedra deduplica)', async () => {
    const { service, ctx, mock } = setup({ meta: { submitted: true } });
    await service.submit(ctx, input);
    expect(mock.submits[0].idempotencyKey).toBe('spot-e0');
  });

  it('poll concluído: fecha a linha com o custo do fornecedor, grava o clipe spot_clip e o candidato ready', async () => {
    const { service, ctx, settles, updates, storage } = setup();
    ctx.candidate.providerRequestId = 'mock-hedra_c3-1';
    await expect(service.poll(ctx)).resolves.toBe('ready');
    expect(settles[0].settle).toMatchObject({ result: 'ok', actualUsd: 0 });
    expect(storage.saveFile).toHaveBeenCalled();
    expect(updates.find((u) => u.status === 'ready')).toMatchObject({
      assetId: 'asset-1',
      measured: { widthPx: 320, heightPx: 280, durationMs: 18_181 },
      framing: { ok: true },
      inspection: { status: 'ok', notes: [] },
    });
  });

  it('ingest recusa clipe curto demais (clip_too_short): candidato failed, o custo já cobrado fica no ledger', async () => {
    const { service, ctx, settles, updates, ingestor } = setup();
    ctx.candidate.providerRequestId = 'mock-hedra_c3-1';
    ingestor.ingest.mockRejectedValue(
      new TerminalProviderError('Clipe de 10000 ms', 'clip_too_short'),
    );
    await expect(service.poll(ctx)).resolves.toBe('failed');
    expect(settles[0].settle).toMatchObject({ result: 'ok' });
    expect(updates.find((u) => u.status === 'failed')).toMatchObject({
      failure: { code: 'clip_too_short' },
    });
    expect(updates.some((u) => u.status === 'ready')).toBe(false);
  });

  it('job falho da Hedra depois de cobrado: candidato failed, linha failed COM o custo do job', async () => {
    const { service, ctx, settles, updates } = setup();
    ctx.candidate.providerRequestId = 'job';
    ctx.provider.result = jest.fn().mockRejectedValue(new SpotClipFailedError('FAILED', 0.64));
    await expect(service.poll(ctx)).resolves.toBe('failed');
    expect(settles[0].settle).toMatchObject({
      result: 'failed',
      actualUsd: 0.64,
      costSource: 'provider_reported',
    });
    expect(updates.find((u) => u.status === 'failed')).toBeDefined();
  });

  it('prazo esgotado: tenta cancelar, linha timed_out (custo estimado mantido) e candidato failed', async () => {
    const { service, ctx, settles } = setup();
    ctx.candidate.providerRequestId = 'job';
    ctx.execution.startedAt = new Date(Date.now() - 16 * 60 * 1000);
    ctx.provider.status = jest.fn().mockResolvedValue('in_progress');
    await expect(service.poll(ctx)).resolves.toBe('failed');
    expect(settles[0].settle).toMatchObject({
      result: 'timed_out',
      failureCode: 'provider_timeout',
    });
  });

  it('falta de saldo gera admin_alert (CAS: um por spot); erro terminal comum não gera', async () => {
    const quota = setup();
    await quota.service.failCandidate(quota.ctx, new TerminalProviderError('x', 'quota'));
    expect(quota.commercials.appendEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'admin_alert', refKind: 'spot' }),
    );
    expect(quota.updates[0]).toMatchObject({ status: 'failed', failure: { code: 'quota' } });
    const plain = setup();
    await plain.service.failCandidate(
      plain.ctx,
      new TerminalProviderError('x', 'provider_rejected'),
    );
    expect(plain.commercials.appendEvent).not.toHaveBeenCalled();
    expect(plain.executions.finish).toHaveBeenCalledWith('e0', 'failed', expect.anything());
  });
});
