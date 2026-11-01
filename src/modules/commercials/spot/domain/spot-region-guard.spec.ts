import { SpotBeat, SpotCoverageRegion } from './spot-document';
import { assertCharacterCovered, assertRegionFree } from './spot-region-guard';

const art = { widthPx: 1080, heightPx: 1350 };
const beats = [
  { id: 'o1', kind: 'offer' },
  { id: 'o2', kind: 'offer' },
] as unknown as SpotBeat[];
const price2: SpotCoverageRegion = {
  id: 'r-price2',
  kind: 'price',
  box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
  offerBeatId: 'o2',
  layer: { source: 'art_pixels' },
};

const attempt = (region: { x: number; y: number; w: number; h: number }) => () =>
  assertRegionFree({ region, coverage: [price2], art, beats });

describe('assertRegionFree — região ∩ cobertas = ∅ antes do submit (design 10.5)', () => {
  it('região sobre o preço da oferta 2: 422 nomeando o bloco', () => {
    expect(attempt({ x: 0.4, y: 0.45, w: 0.3, h: 0.3 })).toThrow(
      expect.objectContaining({
        code: 'SPOT_REGION_INVALID',
        message: expect.stringMatching(/cobrindo o preço da oferta 2/),
        details: {
          reason: 'OVERLAPS_COVERED',
          blocks: [{ id: 'r-price2', kind: 'price', offerBeatId: 'o2' }],
        },
      }),
    );
  });

  it('O1: em full_frame a região é o quadro inteiro e a área livre não é exigida', () => {
    const full = { x: 0, y: 0, w: 1, h: 1 };
    expect(() =>
      assertRegionFree({ region: full, coverage: [price2], art, beats, mode: 'full_frame' }),
    ).not.toThrow();
    expect(() =>
      assertRegionFree({ region: full, coverage: [price2], art, beats, mode: 'over_art' }),
    ).toThrow(expect.objectContaining({ code: 'SPOT_REGION_INVALID' }));
  });

  it('a folga de 4 px conta: a 2 px do bloco é recusado, a ~5 px passa', () => {
    expect(attempt({ x: 0.298, y: 0.5, w: 0.2, h: 0.2 })).toThrow(
      expect.objectContaining({ code: 'SPOT_REGION_INVALID' }),
    );
    expect(attempt({ x: 0.295, y: 0.5, w: 0.2, h: 0.2 })).not.toThrow();
  });

  it('fora da arte e janela pequena têm motivo próprio', () => {
    expect(attempt({ x: 0.9, y: 0, w: 0.3, h: 0.3 })).toThrow(
      expect.objectContaining({ details: expect.objectContaining({ reason: 'OUT_OF_BOUNDS' }) }),
    );
    expect(attempt({ x: 0, y: 0, w: 0.1, h: 0.3 })).toThrow(
      expect.objectContaining({ details: expect.objectContaining({ reason: 'TOO_SMALL' }) }),
    );
  });
});

describe('assertCharacterCovered — set_region em art_as_is (B7, QA-r3)', () => {
  const initial = { x: 0, y: 0, w: 0.47, h: 0.34 };
  const check =
    (next: { x: number; y: number; w: number; h: number }, ctx = 'art_as_is') =>
    () =>
      assertCharacterCovered({ initial, next, contextSource: ctx as 'art_as_is' | 'composite' });

  it('mantém ou cresce (cobrindo a região inicial): aceita', () => {
    expect(check(initial)).not.toThrow();
    expect(check({ x: 0, y: 0, w: 0.52, h: 0.376 })).not.toThrow();
  });

  it('encolhe: 422 CHARACTER_UNCOVERED com texto para leigo', () => {
    expect(check({ x: 0, y: 0, w: 0.4, h: 0.29 })).toThrow(
      expect.objectContaining({
        code: 'SPOT_REGION_INVALID',
        message: 'A janela precisa cobrir todo o personagem que já está na arte.',
        details: expect.objectContaining({ reason: 'CHARACTER_UNCOVERED', blocks: [] }),
      }),
    );
  });

  it('desloca para fora da região inicial: 422 CHARACTER_UNCOVERED', () => {
    expect(check({ x: 0.1, y: 0.05, w: 0.47, h: 0.34 })).toThrow(
      expect.objectContaining({
        details: expect.objectContaining({ reason: 'CHARACTER_UNCOVERED' }),
      }),
    );
  });

  it('composite (corpo desenhado por nós): sem a regra', () => {
    expect(check({ x: 0.3, y: 0.3, w: 0.2, h: 0.1 }, 'composite')).not.toThrow();
  });
});
