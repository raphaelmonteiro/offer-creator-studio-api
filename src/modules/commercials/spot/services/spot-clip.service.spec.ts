import {
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotClipService } from './spot-clip.service';

process.env.MC_FORMATS = 'spot';

type Cand = Record<string, any>;

function setup(
  opts: {
    versionStatus?: string;
    candidates?: Cand[];
    uploads?: boolean;
    executionMeta?: Record<string, unknown>;
  } = {},
) {
  const version = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: opts.versionStatus ?? 'generating',
    document: spotDocFixture(),
    compiled: compiledFixture(18_181),
  };
  const spot = { id: 's1', userId: 'u1', title: 'Spot' };
  const candidates: Cand[] =
    opts.candidates ??
    [0, 1].map((idx) => ({
      id: `c${idx}`,
      versionId: 'v1',
      round: 0,
      idx,
      status: 'pending',
      providerRequestId: null,
      engineKey: 'hedra_c3',
      executionId: `e${idx}`,
    }));
  candidates.forEach((c) => {
    c.vetoes ??= [];
  });
  const executions = new Map(
    candidates.map((c) => [
      c.executionId,
      {
        id: c.executionId,
        meta: opts.uploads
          ? {
              uploads: { imageUrl: 'i', audioUrl: 'a' },
              variantIndex: c.idx,
              ...opts.executionMeta,
            }
          : { variantIndex: c.idx, ...opts.executionMeta },
      },
    ]),
  );
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: async () => spot }],
    ['McSpotVersion', { findOneBy: async () => version }],
    [
      'McSpotCandidate',
      {
        find: async () => candidates,
        findBy: async (w: { status?: string }) =>
          candidates.filter((c) => !w.status || c.status === w.status),
      },
    ],
    ['McSpotExecution', { findOneBy: async ({ id }: { id: string }) => executions.get(id) }],
  ]);
  const moves: Array<Record<string, any>> = [];
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn({}),
  };
  const provider = { upload: jest.fn(async () => ({ imageUrl: 'i', audioUrl: 'a' })) };
  const cand = {
    submit: jest.fn(async (ctx: { candidate: Cand }, _input?: Record<string, any>) => {
      ctx.candidate.status = 'generating';
      ctx.candidate.providerRequestId = `job-${ctx.candidate.idx}`;
    }),
    poll: jest.fn(async (ctx: { candidate: Cand }) => {
      ctx.candidate.status = 'ready';
      return 'ready';
    }),
    failCandidate: jest.fn(async (ctx: { candidate: Cand }, err: { code?: string }) => {
      ctx.candidate.status = 'failed';
      ctx.candidate.failure = {
        code: err.code ?? 'compile_failed',
        message: 'm',
        action: 'refazer',
      };
    }),
  };
  const inputs = {
    build: jest.fn(async () => ({
      image: {},
      audio: {},
      aspectRatio: '3:4',
      background: 'plain',
      side: 'right',
      checkedByVision: true,
    })),
  };
  const state = {
    move: jest.fn(async (_m: unknown, mv: Record<string, any>) => {
      moves.push(mv);
      return true;
    }),
  };
  const queue = { publish: jest.fn() };
  const refunds = { refundUnstartedRound: jest.fn(async () => 0) };
  const executionsSvc = { resume: jest.fn(), patch: jest.fn(), finish: jest.fn() };
  const resolver = { resolve: jest.fn(() => provider) };
  const service = new SpotClipService(
    dataSource as never,
    resolver as never,
    inputs as never,
    cand as never,
    executionsSvc as never,
    state as never,
    queue as never,
    refunds as never,
  );
  return {
    service,
    refunds,
    candidates,
    cand,
    provider,
    inputs,
    moves,
    queue,
    executionsSvc,
    state,
  };
}

const job = { spotId: 's1', versionId: 'v1', round: 0 };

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
