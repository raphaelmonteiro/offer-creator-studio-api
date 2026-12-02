import { SpotDocument } from './spot-document';
import { applyDraftPatch } from './spot-draft';
import { isolateEnv } from '../../../../common/testing/isolate-env';

const offer = (id: string, productId: string, price = '5,89') => ({
  id,
  kind: 'offer',
  productId,
  snapshot: { name: `P ${productId}`, price, originalPrice: null, unit: null, imageUrl: null },
  spoken: 'x',
});
const base = (): SpotDocument =>
  ({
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
          id: 'cp1',
          kind: 'price',
          box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
          offerBeatId: 'o1',
          layer: { source: 'art_pixels' },
        },
      ],
    },
    beats: [{ id: 'op', kind: 'opening', text: 'Olha!' }, offer('o1', 'p1'), offer('o2', 'p2')],
    plan: { preset: 'apresenta', candidatesPerRound: 2 },
    coverageMoments: [],
    finish: {
      vignette: false,
      backgroundPreset: 'none',
      channel: null,
      music: false,
      captions: false,
    },
  }) as unknown as SpotDocument;

const product = (id: string, price: number) => ({ id, name: `P ${id}`, price });

describe('applyDraftPatch — região ∩ cobertas = ∅ antes do submit', () => {
  it('mover o personagem para cima do preço é recusado (422 SPOT_REGION_INVALID, nomeia o bloco)', () => {
    expect(() =>
      applyDraftPatch(base(), { region: { x: 0.45, y: 0.45, w: 0.3, h: 0.3 } }, 6),
    ).toThrow(
      expect.objectContaining({
        code: 'SPOT_REGION_INVALID',
        message: expect.stringMatching(/cobrindo o preço da oferta 1/),
      }),
    );
  });

  it('mover para um canto livre passa e preserva o resto do documento', () => {
    const next = applyDraftPatch(base(), { region: { x: 0.5, y: 0.7, w: 0.4, h: 0.3 } }, 6);
    expect(next.region).toEqual({ x: 0.5, y: 0.7, w: 0.4, h: 0.3 });
    expect(next.beats).toEqual(base().beats);
  });

  it('nova cobertura que cai sob a região atual também é recusada', () => {
    expect(() =>
      applyDraftPatch(
        base(),
        { coverage: [{ kind: 'logo', box: { x: 0.05, y: 0.05, w: 0.2, h: 0.1 } }] },
        6,
      ),
    ).toThrow(expect.objectContaining({ code: 'SPOT_REGION_INVALID' }));
  });
});

describe('applyDraftPatch — ofertas, textos e tier', () => {
  isolateEnv({ clear: ['MC_SPOT_'] });
  it('trocar ofertas mantém o id de quem continua, relê o catálogo e religa a cobertura', () => {
    const next = applyDraftPatch(base(), { products: [product('p2', 9.9), product('p1', 1.5)] }, 6);
    const offers = next.beats.filter((b) => b.kind === 'offer');
    expect(offers.map((b) => b.id)).toEqual(['o2', 'o1']);
    expect((offers[0] as { snapshot: { price: string } }).snapshot.price).toBe('9,90');
    expect(next.coverage.regions[0].offerBeatId).toBe('o1');
  });

  it('oferta removida deixa o bloco sem oferta; mais de 6 ofertas é recusado', () => {
    const next = applyDraftPatch(base(), { products: [product('p2', 9.9)] }, 6);
    expect(next.coverage.regions[0].offerBeatId).toBeNull();
    expect(() => applyDraftPatch(base(), { products: [] }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_OFFER_COUNT_INVALID' }),
    );
  });

  it('abertura com preço é recusada; texto vazio remove o beat; texto novo mantém o id', () => {
    expect(() => applyDraftPatch(base(), { opening: 'Tudo por R$ 9,99 hoje' }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_TEXT_HAS_PRICE' }),
    );
    expect(
      applyDraftPatch(base(), { opening: '' }, 6).beats.some((b) => b.kind === 'opening'),
    ).toBe(false);
    const renamed = applyDraftPatch(base(), { opening: 'Oi, gente!' }, 6).beats[0];
    expect(renamed).toMatchObject({ id: 'op', text: 'Oi, gente!' });
  });

  it('premium desligado e quadro cheio no motor sem fundo preservado são recusados', () => {
    expect(() => applyDraftPatch(base(), { tier: 'premium' }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_TIER_UNAVAILABLE' }),
    );
    expect(() => applyDraftPatch(base(), { mode: 'full_frame' }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_MODE_UNAVAILABLE_FOR_ENGINE' }),
    );
  });

  it('efeito de fundo só em arte do Chroma', () => {
    expect(() =>
      applyDraftPatch(base(), { finish: { backgroundPreset: 'chroma_default' } }, 6),
    ).toThrow(expect.objectContaining({ code: 'SPOT_FINISH_INVALID' }));
  });
});

describe('applyDraftPatch — caixa do personagem (D53)', () => {
  const characterBox = { x: 0.02, y: 0.02, w: 0.4, h: 0.3 };
  const withBox = () => {
    const d = base();
    return { ...d, coverage: { ...d.coverage, characterBox } } as SpotDocument;
  };

  it('patch de cobertura preserva a characterBox detectada', () => {
    const next = applyDraftPatch(
      withBox(),
      { coverage: [{ kind: 'logo', box: { x: 0.7, y: 0.05, w: 0.2, h: 0.1 } }] },
      6,
    );
    expect(next.coverage.characterBox).toEqual(characterBox);
  });

  it('patch sem cobertura preserva a characterBox', () => {
    const next = applyDraftPatch(withBox(), { region: { x: 0.5, y: 0.7, w: 0.4, h: 0.3 } }, 6);
    expect(next.coverage.characterBox).toEqual(characterBox);
  });
});
