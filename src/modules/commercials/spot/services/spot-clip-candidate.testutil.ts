import { SpotEngineMock } from './spot-engine-mock';
import { SpotClipCandidateService } from './spot-clip-candidate.service';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';

/** Montagem comum dos specs do `SpotClipCandidateService` (submit, poll e o modo "Compor a peça"); sem banco e sem rede. */

process.env.MC_PIPELINE_PROVIDER = 'mock';

const engine = (provider: 'hedra' | 'fal') =>
  ({ provider, usdPerS: 0.05, quoteRounding: 'exact', key: 'hedra_c3' }) as never;

export function setup(
  opts: { provider?: 'hedra' | 'fal'; balance?: number | null; meta?: object } = {},
) {
  const calls: Array<{ kind: unknown; id: string; input: Record<string, unknown> }> = [];
  const settles: Array<{ id: string; settle: Record<string, unknown> }> = [];
  const ledger = {
    recordPaidCall: jest.fn(async (input: Record<string, unknown>) => {
      calls.push({ kind: input.kind, id: 'call-1', input });
      return 'call-1';
    }),
    settlePaidCall: jest.fn(async (id: string, settle: Record<string, unknown>) => {
      settles.push({ id, settle });
      return true;
    }),
    attachRequestId: jest.fn(),
    callIdFor: jest.fn(async () => 'call-1'),
  };
  const updates: Array<Record<string, unknown>> = [];
  const assets: Array<Record<string, unknown>> = [];
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => ({ affected: 1 });
      return qb;
    },
    create: (_e: unknown, row: Record<string, unknown>) => row,
    save: jest.fn(async (row: Record<string, unknown>) => {
      assets.push(row);
      return { id: 'asset-1', ...row };
    }),
    update: jest.fn(async (_e: unknown, _w: unknown, patch: Record<string, unknown>) => {
      updates.push(patch);
    }),
  };
  const dataSource = {
    getRepository: () => ({
      update: jest.fn(async (_w: unknown, p: Record<string, unknown>) => updates.push(p)),
    }),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const executions = { patch: jest.fn(), finish: jest.fn() };
  const storage = {
    spotRelDir: () => 'dir',
    saveFile: jest.fn(async () => '/uploads/dir/clip.mp4'),
  };
  const commercials = { appendEvent: jest.fn() };
  const ingestor = {
    ingest: jest.fn(async () => ({
      file: Buffer.from('conformed'),
      extension: 'mp4',
      mimeType: 'video/mp4',
      measured: { widthPx: 320, heightPx: 280, durationMs: 18_181, window: { scale: 1 } },
      framing: { ok: true, bbox: null, score: 0.9 },
      inspection: { status: 'ok', notes: [] },
    })),
  };
  const service = new SpotClipCandidateService(
    dataSource as never,
    ledger as never,
    executions as never,
    storage as never,
    {} as never,
    commercials as never,
    { notify: jest.fn() } as never,
    ingestor as never,
  );
  const mock = new SpotEngineMock(
    'hedra_c3',
    'ok',
    opts.balance === undefined ? 100 : opts.balance,
  );
  const ctx = {
    spot: { id: 's1', userId: 'u1', title: 'Spot' },
    version: { id: 'v1', version: 1 },
    compiled: compiledFixture(18_181),
    document: spotDocFixture(),
    candidate: {
      id: 'c0',
      round: 0,
      idx: 0,
      engineModel: 'hedra-character-3',
      engineKey: 'hedra_c3',
      resolution: '720p',
      seed: null,
      providerRequestId: null,
    },
    execution: {
      id: 'e0',
      attempt: 1,
      startedAt: new Date(),
      meta: { quoteId: 'q1', ...opts.meta },
    },
    provider: mock,
    engine: engine(opts.provider ?? 'hedra'),
    requestAudioMs: 18_181,
  } as never as Parameters<SpotClipCandidateService['submit']>[0];
  return {
    service,
    ctx,
    ledger,
    calls,
    settles,
    updates,
    assets,
    mock,
    executions,
    storage,
    commercials,
    ingestor,
  };
}

export const input = {
  uploads: { imageUrl: 'i', audioUrl: 'a' },
  prompt: 'p',
  aspectRatio: '3:4',
};
