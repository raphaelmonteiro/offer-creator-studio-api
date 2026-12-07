import { TransientProviderError } from '../../../../shared/providers/provider-errors';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotClipService } from './spot-clip.service';
import { SpotRoundFinisher } from './spot-round-finisher';

process.env.MC_FORMATS = 'spot';

/** Montagem comum dos specs do `SpotClipService` (rodada de clipes e submit/reentrega). */
export type Cand = Record<string, any>;

export function setup(
  opts: {
    versionStatus?: string;
    candidates?: Cand[];
    uploads?: boolean;
    executionMeta?: Record<string, unknown>;
    /** O documento da versão (padrão: o spot de hoje) e o que a entrada do motor devolve a mais (a cor-chave do spot composto). */
    document?: unknown;
    roundInputs?: Record<string, unknown>;
  } = {},
) {
  const version = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: opts.versionStatus ?? 'generating',
    document: opts.document ?? spotDocFixture(),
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
    [
      'McSpotExecution',
      {
        findOneBy: async ({ id }: { id: string }) => executions.get(id),
        update: jest.fn(async ({ id }: { id: string }, patch: Record<string, any>) => {
          Object.assign(executions.get(id) ?? {}, patch);
        }),
      },
    ],
  ]);
  const moves: Array<Record<string, any>> = [];
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn({}),
    query: jest.fn(async (): Promise<unknown[]> => []),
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
        code:
          err instanceof TransientProviderError
            ? 'provider_transient'
            : (err.code ?? 'compile_failed'),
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
      ...opts.roundInputs,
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
  const ledger = {
    callIdFor: jest.fn(async (): Promise<string | null> => 'call'),
    settlePaidCall: jest.fn(async () => true),
  };
  const retakes = { open: jest.fn(async () => false) };
  const finisher = new SpotRoundFinisher(
    dataSource as never,
    state as never,
    refunds as never,
    ledger as never,
    cand as never,
    executionsSvc as never,
    retakes as never,
  );
  const service = new SpotClipService(
    dataSource as never,
    resolver as never,
    inputs as never,
    cand as never,
    executionsSvc as never,
    queue as never,
    finisher,
  );
  return {
    service,
    ledger,
    executions,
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

export const job = { spotId: 's1', versionId: 'v1', round: 0 };
