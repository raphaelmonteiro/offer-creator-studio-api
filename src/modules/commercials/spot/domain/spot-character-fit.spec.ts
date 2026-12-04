import { analyzeFigure } from './spot-character-figure';
import {
  characterMinPct,
  cutBandCount,
  cutSpanOf,
  faceRectOf,
  isCutFraming,
} from './spot-character-fit';
import { figureWithNeck } from './spot-character-mask.testutil';

const farmer = analyzeFigure(figureWithNeck({ neckFrom: 201, neckRows: 40 }));
const wideBands = (wide: number) =>
  Array.from({ length: 100 }, () => [0, wide] as [number, number]);

describe('cutBandCount e cutSpanOf', () => {
  it('conta `ceil(ratio × 100)` sem o erro de ponto flutuante (0,44 × 100 passa de 44)', () => {
    expect(0.14 * 100).toBeGreaterThan(14);
    expect(0.28 * 100).toBeGreaterThan(28);
    expect(cutBandCount(0.14)).toBe(14);
    expect(cutBandCount(0.28)).toBe(28);
    expect(cutBandCount(0.44)).toBe(44);
    expect(cutBandCount(0.441)).toBe(45);
    expect(cutBandCount(0.95)).toBe(95);
    expect(cutBandCount(0)).toBe(1);
    expect(cutBandCount(1)).toBe(100);
  });

  it('une as faixas de 0 a `count - 1`, e sem ratio usa todas', () => {
    expect(cutSpanOf(farmer.bands, 0.1)).toEqual([0.2, 0.8]);
    expect(cutSpanOf(farmer.bands, 0.44)).toEqual([0.0333, 0.9667]);
    expect(cutSpanOf(farmer.bands, null)).toEqual([0.0333, 0.9667]);
    expect(cutSpanOf([null, null], 0.5)).toBeNull();
  });

  it('só meio corpo e busto são cortados pela linha', () => {
    expect(
      ['full', 'edge_cut', 'half_body', 'bust'].filter((f) => isCutFraming(f as never)),
    ).toEqual(['half_body', 'bust']);
  });
});

describe('characterMinPct', () => {
  const base = { cutRatio: 0.44, floorPct: 18 };

  it('inteiro e cortado na borda medem a altura: o mínimo é o próprio piso', () => {
    const figure = { width: 600, height: 1000, bands: wideBands(1) };
    expect(
      characterMinPct({ ...base, figure, framing: 'full', cutRatio: null, format: '9:16' }),
    ).toBe(18);
    expect(
      characterMinPct({ ...base, figure, framing: 'edge_cut', cutRatio: null, format: '4:5' }),
    ).toBe(18);
  });

  it('busto de figura estreita: a escala dá 17 % e vale o piso de 18 %', () => {
    const figure = { width: 530, height: 1000, bands: wideBands(1) };
    expect(characterMinPct({ ...base, figure, framing: 'bust', format: '9:16' })).toBe(18);
  });

  it('busto de figura larga em 9:16: 0,18 × 1920 × 0,6 / 1080 = 19,2 %', () => {
    const figure = { width: 600, height: 1000, bands: wideBands(1) };
    expect(characterMinPct({ ...base, figure, framing: 'bust', format: '9:16' })).toBeCloseTo(
      19.2,
      6,
    );
    expect(characterMinPct({ ...base, figure, framing: 'half_body', format: '9:16' })).toBeCloseTo(
      19.2,
      6,
    );
  });

  it('a conta muda com o formato (4:5 é mais baixo) e com a largura da silhueta nas linhas do corte', () => {
    const figure = { width: 600, height: 1000, bands: wideBands(1) };
    expect(characterMinPct({ ...base, figure, framing: 'bust', format: '4:5' })).toBe(18);
    const tall = { width: 1000, height: 1000, bands: wideBands(1) };
    expect(characterMinPct({ ...base, figure: tall, framing: 'bust', format: '4:5' })).toBeCloseTo(
      22.5,
      6,
    );
    const narrowTop = {
      width: 1000,
      height: 1000,
      bands: [...wideBands(0.5).slice(0, 44), ...wideBands(1).slice(44)],
    };
    expect(characterMinPct({ ...base, figure: narrowTop, framing: 'bust', format: '4:5' })).toBe(
      18,
    );
    expect(
      characterMinPct({
        ...base,
        cutRatio: 0.5,
        figure: narrowTop,
        framing: 'bust',
        format: '4:5',
      }),
    ).toBeCloseTo(22.5, 6);
  });
});

describe('faceRectOf', () => {
  it('inteiro: a caixa do rosto em frações do retângulo do bloco', () => {
    const face = faceRectOf({
      figure: farmer,
      framing: 'full',
      cutRatio: null,
      rect: { x: 0.1, y: 0.5, w: 0.2, h: 0.4 },
    });
    expect(face.x).toBeCloseTo(0.1 + 0.2 * 0.2, 9);
    expect(face.y).toBeCloseTo(0.5, 9);
    expect(face.w).toBeCloseTo(0.12, 9);
    expect(face.h).toBeCloseTo(0.4 * 0.22, 9);
  });

  it('busto em 0,44: o retângulo vai só até a linha e sem as laterais vazias', () => {
    const face = faceRectOf({
      figure: farmer,
      framing: 'bust',
      cutRatio: 0.44,
      rect: { x: 0.1, y: 0.6, w: 0.5, h: 0.4 },
    });
    expect(face.x).toBeCloseTo(0.1 + ((0.2 - 0.0333) / 0.9334) * 0.5, 9);
    expect(face.w).toBeCloseTo((0.6 / 0.9334) * 0.5, 9);
    expect(face.y).toBeCloseTo(0.6, 9);
    expect(face.h).toBeCloseTo((0.22 / 0.44) * 0.4, 9);
  });

  it('o cortado na borda usa a figura toda, mesmo com um corte no campo', () => {
    const full = faceRectOf({
      figure: farmer,
      framing: 'edge_cut',
      cutRatio: 0.44,
      rect: { x: 0, y: 0, w: 1, h: 1 },
    });
    expect(full.h).toBeCloseTo(0.22, 9);
  });
});
