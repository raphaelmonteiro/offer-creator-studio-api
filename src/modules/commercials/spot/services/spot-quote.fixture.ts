import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotQuoteService } from './spot-quote.service';
import { assetRepository } from './spot-composed-offer.testutil';

process.env.MC_FORMATS = 'spot';

interface QuoteSetupOptions {
  spentUsd?: number;
  product?: Record<string, unknown> | null;
  /** Linhas de `animation_assets` (o plano de trás da arte recapturada, `video_art`). */
  assets?: Array<Record<string, unknown>>;
}

/** Montagem comum dos specs do `SpotQuoteService`: o spot, a versão e a cotação em memória, o catálogo e o ledger simulados. */
export function setup(version: Record<string, unknown> = {}, opts: QuoteSetupOptions = {}) {
  const spot = { id: 's1', userId: 'u1', tier: 'economico', revision: 4, currentVersionId: 'v1' };
  const row = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: 'compiled',
    rounds: 0,
    document: spotDocFixture(),
    compiled: compiledFixture(18_181),
    ...version,
  };
  const saved: Array<Partial<McSpotQuote>> = [];
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: jest.fn().mockResolvedValue(spot) }],
    ['McSpotVersion', { findOneBy: jest.fn().mockResolvedValue(row) }],
    ['AnimationAsset', assetRepository(opts.assets ?? [])],
    [
      'McSpotQuote',
      {
        create: (x: Record<string, unknown>) => x,
        save: jest.fn(async (x: Record<string, unknown>) => {
          saved.push(x);
          return { id: 'q1', ...x };
        }),
      },
    ],
  ]);
  const dataSource = { getRepository: (e: { name: string }) => repos.get(e.name) };
  const products = {
    findOne: jest.fn(async () => {
      if (opts.product === null) throw new Error('nao existe');
      return opts.product ?? { id: 'p1', name: 'Arroz Tio João', price: 25.9 };
    }),
  };
  const ledger = { versionSpentUsd: jest.fn().mockResolvedValue(opts.spentUsd ?? 0) };
  const coverage = { assertSpotUncovered: jest.fn(async () => undefined) };
  const service = new SpotQuoteService(
    dataSource as never,
    products as never,
    ledger as never,
    coverage as never,
  );
  return { service, saved, products, ledger, coverage };
}
