import { analyzeFigure } from './spot-character-figure';
import { characterMinPct, cutBandCount, cutSpanOf, isCutFraming } from './spot-character-fit';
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
