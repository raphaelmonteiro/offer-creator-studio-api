/** Fixtures dos specs de cotação, confirmação e clipes do spot (sem banco, sem rede). */

export const OFFER_ID = '11111111-1111-4111-8111-111111111111';

export const spotDocFixture = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 2,
  art: {
    kind: 'upload',
    assetId: 'art-1',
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
    voiceId: 'voz',
    voiceDelivery: null,
    lexicon: [],
    subject: 'A 3D animated young woman',
    origin: 'mascot',
  },
  tier: 'economico',
  mode: 'over_art',
  contextSource: 'art_as_is',
  region: { x: 0, y: 0.66, w: 0.45, h: 0.34 },
  coverage: { status: 'confirmed', source: 'operator', regions: [] },
  beats: [
    { id: 'op', kind: 'opening', text: 'Olha as ofertas!' },
    {
      id: OFFER_ID,
      kind: 'offer',
      source: 'catalog',
      productId: 'p1',
      snapshot: { name: 'Arroz', price: '24,90', originalPrice: null, unit: null, imageUrl: null },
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
  ...over,
});

export const compiledFixture = (totalMs = 20_000, over: Record<string, unknown> = {}) => ({
  compileHash: 'ch',
  compilerVersion: 1,
  audioAssetId: 'audio-1',
  totalMs,
  beats: [
    {
      beatId: 'op',
      ttsAssetId: 't1',
      ttsText: 'Olha as ofertas!',
      startMs: 0,
      endMs: 3000,
      speechStartMs: 100,
      speechEndMs: 2900,
      durationMs: 3000,
      spokenCheck: null,
    },
    {
      beatId: OFFER_ID,
      ttsAssetId: 't2',
      ttsText: 'Arroz, por vinte e quatro reais e noventa centavos',
      startMs: 3200,
      endMs: 6200,
      speechStartMs: 3300,
      speechEndMs: 6100,
      durationMs: 3000,
      spokenCheck: null,
    },
  ],
  highlights: [],
  warnings: [],
  engine: null,
  ...over,
});
