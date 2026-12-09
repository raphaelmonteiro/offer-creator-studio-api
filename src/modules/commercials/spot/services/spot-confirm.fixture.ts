import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { SpotRoundOpener } from './spot-round-opener';
import { SpotConfirmService } from './spot-confirm.service';

process.env.MC_FORMATS = 'spot';
process.env.MC_PIPELINE_PROVIDER = 'mock';

/** Montagem comum dos specs do `SpotConfirmService` (produzir/gerar outro e operações N+1). */
export interface Opts {
  quote?: Record<string, unknown> | null;
  spot?: Record<string, unknown>;
  version?: Record<string, unknown>;
  claimAffected?: number;
  moveWins?: boolean;
  spentUsd?: number;
  /** O `assertRenderAvailable` do worker; sem ele o render está disponível. */
  assertRender?: jest.Mock;
}

export function setup(opts: Opts = {}) {
  const spot = {
    id: 's1',
    userId: 'u1',
    tier: 'economico',
    revision: 4,
    currentVersionId: 'v1',
    ...opts.spot,
  };
  const version = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: 'compiled',
    rounds: 0,
    ownCredits: 1,
    accumulatedCredits: 1,
    compileHash: 'ch',
    document: spotDocFixture(),
    compiled: compiledFixture(18_181),
    ...opts.version,
  };
  const quote =
    opts.quote === null
      ? null
      : {
          id: 'q1',
          spotId: 's1',
          userId: 'u1',
          baseVersionId: 'v1',
          operation: 'produce',
          credits: 19,
          expectedRevision: 4,
          blocked: null,
          confirmedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          ...opts.quote,
        };
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: jest.fn().mockResolvedValue(spot) }],
    ['McSpotVersion', { findOneBy: jest.fn().mockResolvedValue(version) }],
    ['McSpotQuote', { findOneBy: jest.fn().mockResolvedValue(quote) }],
  ]);
  const saved: Array<{ entity: string; row: Record<string, any> }> = [];
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => ({ affected: opts.claimAffected ?? 1 });
      return qb;
    },
    create: (entity: { name: string }, row: Record<string, unknown>) => ({
      __e: entity.name,
      ...row,
    }),
    save: jest.fn(async (row: Record<string, any>) => {
      const saved1 = { id: `${row.__e}-${saved.length + 1}`, ...row };
      saved.push({ entity: row.__e, row: saved1 });
      return saved1;
    }),
    update: jest.fn(),
  };
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const state = { move: jest.fn(async () => opts.moveWins ?? true) };
  const queue = { publish: jest.fn() };
  const views = { load: jest.fn(async () => ({ id: 's1' })) };
  const ledger = { versionSpentUsd: jest.fn().mockResolvedValue(opts.spentUsd ?? 0) };
  const resolver = { resolve: jest.fn() } as unknown as SpotClipProviderResolver;
  const regions = { setRegion: jest.fn(async () => true) };
  const speech = { confirm: jest.fn(async () => true) };
  const composedOffer = { confirm: jest.fn(async () => true) };
  const commercials = {
    assertRenderAvailable: opts.assertRender ?? jest.fn().mockResolvedValue(undefined),
  };
  const service = new SpotConfirmService(
    dataSource as never,
    state as never,
    new SpotRoundOpener(queue as never),
    views as never,
    ledger as never,
    resolver,
    regions as never,
    speech as never,
    composedOffer as never,
    commercials as never,
  );
  return {
    service,
    state,
    queue,
    saved,
    manager,
    resolver,
    regions,
    speech,
    composedOffer,
    commercials,
  };
}

export const dto = { quoteId: 'q1', expectedRevision: 4 };
export const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code }),
  );
