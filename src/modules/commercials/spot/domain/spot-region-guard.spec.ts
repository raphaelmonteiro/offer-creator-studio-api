import { isRegionScaleCompatible, regionContains } from './spot-region';
import { SpotRuleError } from './spot-errors';
import { SpotBeat, SpotCoverageRegion, SpotDocument } from './spot-document';
import {
  assertCharacterCovered,
  assertInitialWindowCoversCharacter,
  assertRegionFree,
  assertWindowCoversInitial,
  suggestCharacterWindow,
} from './spot-region-guard';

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
      assertCharacterCovered({
        required: initial,
        next,
        contextSource: ctx as 'art_as_is' | 'composite',
      });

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

describe('janela inicial contra a caixa do personagem (B8, D53)', () => {
  const characterBox = { x: 0.02, y: 0.02, w: 0.5, h: 0.4 };
  const doc = (over: Partial<SpotDocument> & { box?: unknown }): SpotDocument =>
    ({
      art,
      mode: 'over_art',
      contextSource: 'art_as_is',
      region: { x: 0, y: 0, w: 0.47, h: 0.34 },
      coverage: { status: 'confirmed', source: 'operator', regions: [], characterBox },
      beats: [],
      ...over,
    }) as unknown as SpotDocument;

  it('janela que não contém a caixa: 422 com motivo, caixa e janela sugerida (folga de 4 %)', () => {
    expect(() => assertInitialWindowCoversCharacter(doc({}))).toThrow(
      expect.objectContaining({
        code: 'SPOT_REGION_INVALID',
        message: 'A janela precisa cobrir todo o personagem da arte (inclusive o que ele segura).',
        details: {
          reason: 'CHARACTER_UNCOVERED',
          blocks: [],
          characterBox,
          requested: { x: 0, y: 0, w: 0.47, h: 0.34 },
          suggested: { x: 0, y: 0, w: 0.56, h: 0.46 },
        },
      }),
    );
  });

  it('tolerância de 0,5 % por lado: dentro aceita, além recusa', () => {
    const tight = { x: 0.0251, y: 0.0251, w: 0.4985, h: 0.3985 }; // início 0,51 % aquém
    const ok = { x: 0.024, y: 0.024, w: 0.4985, h: 0.3985 }; // início 0,4 % aquém, fim 0,25 % além
    const okDoc = doc({ region: ok });
    expect(() => assertInitialWindowCoversCharacter(okDoc)).not.toThrow();
    expect(() => assertInitialWindowCoversCharacter(doc({ region: tight }))).toThrow(
      expect.objectContaining({
        details: expect.objectContaining({ reason: 'CHARACTER_UNCOVERED' }),
      }),
    );
  });

  it('sem caixa (não rodou ou null), composite e full_frame: não bloqueia', () => {
    const cov = (b: unknown) => ({
      status: 'confirmed',
      source: 'operator',
      regions: [],
      characterBox: b,
    });
    expect(() =>
      assertInitialWindowCoversCharacter(doc({ coverage: cov(undefined) as never })),
    ).not.toThrow();
    expect(() =>
      assertInitialWindowCoversCharacter(doc({ coverage: cov(null) as never })),
    ).not.toThrow();
    expect(() =>
      assertInitialWindowCoversCharacter(doc({ contextSource: 'composite' })),
    ).not.toThrow();
    expect(() => assertInitialWindowCoversCharacter(doc({ mode: 'full_frame' }))).not.toThrow();
  });

  describe('suggestCharacterWindow', () => {
    it('limita à folga dentro do quadro e a 0,65 por lado', () => {
      expect(suggestCharacterWindow({ x: 0.3, y: 0.3, w: 0.2, h: 0.2 }, [], art)).toEqual({
        x: 0.26,
        y: 0.26,
        w: 0.28,
        h: 0.28,
      });
      expect(suggestCharacterWindow({ x: 0.1, y: 0.1, w: 0.6, h: 0.3 }, [], art)).toBeNull();
    });

    it('caixa pequena cresce até o lado mínimo; encosta no quadro sem sair', () => {
      const out = suggestCharacterWindow({ x: 0.9, y: 0.9, w: 0.08, h: 0.08 }, [], art);
      expect(out).toEqual({ x: 0.82, y: 0.82, w: 0.18, h: 0.18 });
    });

    it('respeita as regiões cobertas: se a janela sugerida as tocaria, devolve null', () => {
      expect(suggestCharacterWindow(characterBox, [price2], art)).not.toBeNull();
      const near: SpotCoverageRegion = { ...price2, box: { x: 0.55, y: 0.1, w: 0.2, h: 0.2 } };
      expect(suggestCharacterWindow(characterBox, [near], art)).toBeNull();
    });
  });
});

describe('set_region: 422 CHARACTER_UNCOVERED com suggested (D52 + D53)', () => {
  it('suggested contém a região inicial e a caixa do personagem', () => {
    const initial = { x: 0, y: 0, w: 0.47, h: 0.34 };
    const box = { x: 0.3, y: 0.2, w: 0.2, h: 0.15 };
    const document = {
      art,
      mode: 'over_art',
      contextSource: 'art_as_is',
      region: initial,
      coverage: { status: 'confirmed', source: 'operator', regions: [], characterBox: box },
      beats: [],
    } as unknown as SpotDocument;
    const next = { x: 0.1, y: 0.1, w: 0.3, h: 0.2 };
    let details: Record<string, unknown> | undefined;
    try {
      assertWindowCoversInitial(document, next, initial);
    } catch (err) {
      details = (err as SpotRuleError).details;
    }
    expect(details).toMatchObject({ reason: 'CHARACTER_UNCOVERED', initial, requested: next });
    const suggested = details?.suggested as { x: number; y: number; w: number; h: number };
    expect(regionContains(suggested, initial)).toBe(true);
    expect(regionContains(suggested, box)).toBe(true);
  });

  it('suggested respeita a proporção da região inicial e passa na própria cotação', () => {
    const initial = { x: 0, y: 0, w: 0.47, h: 0.34 };
    const box = { x: 0.3, y: 0.2, w: 0.2, h: 0.15 };
    const document = {
      art,
      mode: 'over_art',
      contextSource: 'art_as_is',
      region: initial,
      coverage: { status: 'confirmed', source: 'operator', regions: [], characterBox: box },
      beats: [],
    } as unknown as SpotDocument;
    let details: Record<string, unknown> | undefined;
    try {
      assertWindowCoversInitial(document, { x: 0.1, y: 0.1, w: 0.3, h: 0.2 }, initial);
    } catch (err) {
      details = (err as SpotRuleError).details;
    }
    const suggested = details?.suggested as { x: number; y: number; w: number; h: number };
    expect(suggested).not.toBeNull();
    expect(isRegionScaleCompatible(initial, suggested, art)).toBe(true);
    expect(() => assertWindowCoversInitial(document, suggested, initial)).not.toThrow();
  });

  it('suggested é null quando a proporção não cabe em 0,65', () => {
    const initial = { x: 0, y: 0, w: 0.47, h: 0.34 };
    const box = { x: 0.1, y: 0.1, w: 0.9, h: 0.2 };
    const document = {
      art,
      mode: 'over_art',
      contextSource: 'art_as_is',
      region: initial,
      coverage: { status: 'confirmed', source: 'operator', regions: [], characterBox: box },
      beats: [],
    } as unknown as SpotDocument;
    let details: Record<string, unknown> | undefined;
    try {
      assertWindowCoversInitial(document, { x: 0, y: 0, w: 0.3, h: 0.2 }, initial);
    } catch (err) {
      details = (err as SpotRuleError).details;
    }
    expect(details?.suggested).toBeNull();
  });
});
