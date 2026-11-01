import {
  assertOfferCount,
  buildSpotDocument,
  BuildSpotDocumentInput,
} from './spot-document.builder';
import { SpotRuleError } from './spot-errors';

const product = (id: string, name: string, price: number | string) => ({ id, name, price });
const base = (over: Partial<BuildSpotDocumentInput> = {}): BuildSpotDocumentInput => ({
  art: {
    assetId: 'art-1',
    widthPx: 1080,
    heightPx: 1350,
    aspectRatio: '4:5',
    hash: 'h',
    source: null,
  },
  character: {
    kitId: 'k',
    bibleVersion: 1,
    bibleVersionId: 'b',
    masterViewAssetId: 'mv',
    voiceId: 'v',
    voiceDelivery: null,
    lexicon: [],
    subject: 'A 3D chef',
    origin: 'mascot',
  },
  tier: 'economico',
  mode: 'over_art',
  contextSource: 'art_as_is',
  products: [product('p1', 'Arroz Tio João 5kg', 24.9), product('p2', 'Feijão', '7.5')],
  preset: 'apresenta',
  ...over,
});

describe('buildSpotDocument', () => {
  it('beat de oferta vem do catálogo (preço 24,90 por extenso) e abertura/fechamento ficam nas pontas', () => {
    const doc = buildSpotDocument(base({ opening: 'Olá, vizinho!', closing: 'Até domingo!' }));
    expect(doc.schemaVersion).toBe(2);
    expect(doc.beats.map((b) => b.kind)).toEqual(['opening', 'offer', 'offer', 'closing']);
    const offer = doc.beats[1];
    expect(offer).toMatchObject({
      kind: 'offer',
      snapshot: { name: 'Arroz Tio João 5kg', price: '24,90' },
      spoken: 'Arroz Tio João 5kg, por vinte e quatro reais e noventa centavos',
    });
    expect(doc.beats[2]).toMatchObject({ snapshot: { price: '7,50' } });
    expect(doc.coverageMoments).toEqual([]);
    expect(doc.contextSource).toBe('art_as_is');
    expect(doc.finish).toMatchObject({
      vignette: false,
      backgroundPreset: 'none',
      music: false,
      captions: false,
    });
  });

  it('arte enviada sem cobertura fica pending; com blocos fica confirmed e liga o beat da oferta', () => {
    expect(buildSpotDocument(base()).coverage).toMatchObject({
      status: 'pending',
      source: 'operator',
    });
    const doc = buildSpotDocument(
      base({
        coverage: [{ kind: 'price', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, offerIndex: 1 }],
      }),
    );
    expect(doc.coverage.status).toBe('confirmed');
    expect(doc.coverage.regions[0].offerBeatId).toBe(doc.beats[1].id);
  });

  it('arte do Chroma (sourceArt) marca a cobertura como layout', () => {
    const source = { kind: 'flyer' as const, id: 'f', pageIndex: 0, snapshotHash: 'x' };
    const doc = buildSpotDocument(
      base({
        art: { ...base().art, source },
        coverage: [{ kind: 'text', box: { x: 0, y: 0, w: 0.3, h: 0.1 } }],
      }),
    );
    expect(doc.art.kind).toBe('chroma');
    expect(doc.coverage.source).toBe('layout');
  });

  it('recusa preço na abertura e não grava nada', () => {
    expect(() => buildSpotDocument(base({ opening: 'Tudo por R$ 9,99 hoje' }))).toThrow(
      expect.objectContaining({
        code: 'SPOT_TEXT_HAS_PRICE',
        details: { field: 'opening', match: 'R$ 9,99' },
      }),
    );
  });

  it('O1: full_frame com todos os cantos cobertos não recusa: a região é o quadro inteiro', () => {
    const everywhere = [{ kind: 'text' as const, box: { x: 0, y: 0, w: 1, h: 1 } }];
    const doc = buildSpotDocument(base({ mode: 'full_frame', coverage: everywhere }));
    expect(doc.region).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    // com canto livre, a região continua sendo o canto sugerido (mantém o documento coerente se voltar a over_art)
    const free = buildSpotDocument(base({ mode: 'full_frame' }));
    expect(free.region.w).toBeLessThan(1);
  });

  it('região sobre bloco coberto, sem canto livre e índice de oferta inexistente', () => {
    const covered = [{ kind: 'price' as const, box: { x: 0.5, y: 0.6, w: 0.5, h: 0.4 } }];
    expect(() =>
      buildSpotDocument(base({ coverage: covered, region: { x: 0.55, y: 0.65, w: 0.4, h: 0.3 } })),
    ).toThrow(expect.objectContaining({ code: 'SPOT_REGION_INVALID' }));
    const everywhere = [{ kind: 'text' as const, box: { x: 0, y: 0, w: 1, h: 1 } }];
    expect(() => buildSpotDocument(base({ coverage: everywhere }))).toThrow(
      expect.objectContaining({ code: 'SPOT_REGION_INVALID', details: { reason: 'NO_FREE_AREA' } }),
    );
    expect(() =>
      buildSpotDocument(
        base({ coverage: [{ kind: 'price', box: { x: 0, y: 0, w: 0.1, h: 0.1 }, offerIndex: 5 }] }),
      ),
    ).toThrow(expect.objectContaining({ code: 'SPOT_COVERAGE_INVALID' }));
  });

  it('produto sem preço legível e efeito de fundo em arte enviada são recusados', () => {
    expect(() => buildSpotDocument(base({ products: [product('p', 'X', 'abc')] }))).toThrow(
      expect.objectContaining({ code: 'SPOT_OFFER_PRODUCT_NOT_FOUND' }),
    );
    expect(() =>
      buildSpotDocument(base({ finish: { backgroundPreset: 'chroma_default' } })),
    ).toThrow(SpotRuleError);
  });
});

describe('assertOfferCount', () => {
  it.each([0, 7])('%i ofertas → SPOT_OFFER_COUNT_INVALID', (n) => {
    expect(() => assertOfferCount(n, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_OFFER_COUNT_INVALID' }),
    );
  });
  it('1 e 6 passam', () => {
    expect(() => assertOfferCount(1, 6)).not.toThrow();
    expect(() => assertOfferCount(6, 6)).not.toThrow();
  });
});
