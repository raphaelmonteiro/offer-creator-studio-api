import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotDraftService } from './spot-draft.service';

/** O documento (spot de hoje, arte enviada) que os specs do `PATCH draft` editam. */
export const spotDraftDocument = {
  schemaVersion: 1,
  art: {
    kind: 'upload',
    assetId: 'a',
    sourceArt: null,
    widthPx: 1080,
    heightPx: 1350,
    aspectRatio: '4:5',
    hash: 'h',
  },
  character: {
    kitId: 'k',
    bibleVersion: 1,
    bibleVersionId: 'b',
    masterViewAssetId: 'm',
    voiceId: 'v',
    voiceDelivery: null,
    lexicon: [],
    subject: 's',
    origin: 'mascot',
  },
  tier: 'economico',
  mode: 'over_art',
  contextSource: 'art_as_is',
  region: { x: 0, y: 0, w: 0.45, h: 0.34 },
  coverage: {
    status: 'confirmed',
    source: 'operator',
    regions: [
      {
        id: 'cp',
        kind: 'price',
        box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
        offerBeatId: null,
        layer: { source: 'art_pixels' },
      },
    ],
  },
  beats: [
    {
      id: 'o1',
      kind: 'offer',
      productId: 'p1',
      snapshot: { name: 'Arroz', price: '5,89', originalPrice: null, unit: null, imageUrl: null },
      spoken: 'x',
    },
  ],
  plan: { preset: 'apresenta', candidatesPerRound: 2 },
  coverageMoments: [],
  finish: {
    vignette: false,
    backgroundPreset: 'none',
    channel: null,
    music: false,
    captions: false,
  },
};

/** O `SpotDraftService` com o spot, a versão, a transação e as dependências simulados. */
export function draftSetup(status: string, revision = 3, doc: unknown = spotDraftDocument) {
  const spot = { id: 's1', userId: 'u1', currentVersionId: 'v1', revision };
  const version = { id: 'v1', spotId: 's1', version: 1, status, document: doc };
  const repos = new Map<unknown, unknown>([
    [McSpot, { findOneBy: jest.fn().mockResolvedValue(spot) }],
    [McSpotVersion, { findOneBy: jest.fn().mockResolvedValue(version) }],
  ]);
  const affected = { affected: 1 };
  const qb: Record<string, unknown> = {};
  for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
  qb.execute = async () => affected;
  const stored = { present: false, box: null as unknown };
  const manager = {
    createQueryBuilder: () => qb,
    update: jest.fn(),
    query: jest.fn(async () => [stored]),
  };
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const state = { move: jest.fn().mockResolvedValue(true) };
  const commercials = { appendEvent: jest.fn() };
  const views = { load: jest.fn().mockResolvedValue({ ok: true }) };
  const products = { findOne: jest.fn() };
  const service = new SpotDraftService(
    dataSource as never,
    products as never,
    state as never,
    commercials as never,
    views as never,
  );
  return { service, state, manager, affected, commercials, stored, products };
}
