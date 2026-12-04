import {
  analyzeFigure,
  cutMinRatioOf,
  defaultCutRatios,
  neckRowOf,
  rowSpansOf,
} from './spot-character-figure';
import { figureWithNeck, maskOfWidths } from './spot-character-mask.testutil';
import { seedFigureMask } from './spot-character-seed-figure.testutil';

/** Figura de 1000 linhas por 600 px: a largura de cada linha vem de `wide(y)`, em px inteiros. */
const figureBy = (wide: (y: number) => number) =>
  maskOfWidths(
    600,
    Array.from({ length: 1000 }, (_, y) => Math.round(wide(y))),
  );
const neckOf = (wide: (y: number) => number) => analyzeFigure(figureBy(wide));
const linear = (y: number, [y0, w0]: [number, number], [y1, w1]: [number, number]) =>
  w0 + ((y - y0) * (w1 - w0)) / (y1 - y0);

/** Cabeça que alarga até 0,36 (500 px), estreita até a junção em 0,69 (`junction` px) e alarga nos ombros até 560 px. */
const bigHeadWith =
  (junction: number) =>
  (y: number): number => {
    if (y <= 360) return linear(y, [0, 100], [360, 500]);
    if (y <= 690) return linear(y, [360, 500], [690, junction]);
    return Math.min(560, linear(y, [690, junction], [800, 560]));
  };
/** A junção com metade da largura da cabeça. */
const bigHead = bigHeadWith(250);

describe('Pescoço da figura (D-21)', () => {
  it('Fazendeiro (pescoço no meio da faixa, sem encostar em nenhuma ponta): 0,22, busto 0,44 e meio corpo 0,70', () => {
    const figure = analyzeFigure(figureWithNeck({ neckFrom: 201, neckRows: 40 }));
    expect([figure.neckRatio, figure.defaults]).toEqual([0.22, { bust: 0.44, halfBody: 0.7 }]);
  });

  it('Pescoço no começo da faixa: a sequência mais estreita é a linha de 12 % e a cabeça, acima, é mais larga', () => {
    const figure = neckOf((y) => (y < 120 ? 400 : y === 120 ? 100 : 560));
    expect(figure.neckRatio).toBe(0.12);
    expect(figure.defaults).toEqual({ bust: 0.24, halfBody: 0.38 });
  });

  it('o pescoço do começo da faixa é o meio da sequência, quando ela tem várias linhas', () => {
    const spans = rowSpansOf(figureBy((y) => (y < 120 ? 400 : y < 140 ? 100 : 560)));
    expect(neckRowOf(spans)).toBe(129);
  });

  it('Silhueta que só alarga: sem pescoço (0,25), mesmo com uma cintura mais estreita em 0,70', () => {
    const figure = neckOf((y) =>
      y <= 550
        ? linear(y, [0, 100], [550, 560])
        : y <= 700
          ? linear(y, [550, 560], [700, 300])
          : 560,
    );
    expect(figure.neckRatio).toBe(0.25);
    expect(figure.defaults).toEqual({ bust: 0.5, halfBody: 0.8 });
  });
});

describe('Pescoço da cabeça grande (D-21)', () => {
  it('Cabeça maior que a faixa: o pescoço é a junção da cabeça com o corpo (0,69), e o busto nasce em 0,72', () => {
    const figure = neckOf(bigHead);
    expect(figure.neckRatio).toBe(0.69);
    expect(figure.face).toEqual({ x: 0.0833, y: 0, w: 0.8333, h: 0.69 });
    expect(figure.cutRange.min).toBe(0.72);
    expect(figure.defaults).toEqual({ bust: 0.72, halfBody: 0.85 });
  });

  it('Cabeça sem junção: a silhueta estreita até 85 % sem voltar a alargar, e o pescoço é o fim da faixa (0,55)', () => {
    const figure = neckOf((y) =>
      y <= 300 ? linear(y, [0, 380], [300, 500]) : linear(y, [300, 500], [999, 100]),
    );
    expect(figure.neckRatio).toBe(0.55);
    expect(figure.defaults).toEqual({ bust: 0.6, halfBody: 0.85 });
  });

  it('o cone que só estreita do alto à base também não tem junção: 0,55 (e não mais 0,25)', () => {
    const cone = rowSpansOf(figureBy((y) => 560 - Math.floor(y / 2)));
    expect(neckRowOf(cone)).toBe(550);
    expect(analyzeFigure(figureBy((y) => 560 - Math.floor(y / 2))).neckRatio).toBe(0.55);
  });

  it('a junção só vale com até 85 % da largura da linha mais larga: uma cintura rasa não é pescoço (0,55)', () => {
    expect(neckOf(bigHeadWith(425)).neckRatio).toBeCloseTo(0.69, 2);
    expect(neckOf(bigHeadWith(426)).neckRatio).toBe(0.55);
  });

  it('a junção não pode encostar na linha de 85 %: o corpo que segue estreitando até lá deixa o pescoço em 0,55', () => {
    const narrowingBody = (y: number) => (y <= 360 ? bigHead(y) : linear(y, [360, 500], [999, 60]));
    expect(neckOf(narrowingBody).neckRatio).toBe(0.55);
  });

  it('Cabeção da semente: o pescoço fica na junção (entre 0,66 e 0,72), com os olhos e a boca dentro da caixa do rosto', async () => {
    const figure = analyzeFigure(await seedFigureMask('bobblehead'));
    const art = { top: 70, height: 728 };
    const mouthBottom = (457 - art.top) / art.height;
    const eyes = (304 - art.top) / art.height;
    expect(figure.neckRatio).toBeGreaterThanOrEqual(0.66);
    expect(figure.neckRatio).toBeLessThanOrEqual(0.72);
    expect(figure.face.y).toBe(0);
    expect(figure.face.h).toBeGreaterThan(mouthBottom);
    expect(figure.face.h).toBeGreaterThan(eyes);
    expect(figure.defaults.bust).toBeGreaterThan(figure.neckRatio + 0.03 - 1e-9);
    expect(figure.defaults).toEqual({ bust: 0.72, halfBody: 0.85 });
    expect(figure.cutRange.min).toBe(cutMinRatioOf(figure.neckRatio));
  });
});

describe('Linha padrão com o piso pescoço + 0,03 (D-21)', () => {
  it('quando a conta dá menos que o piso, vale o piso arredondado para cima em 2 casas', () => {
    expect(defaultCutRatios(0.6912)).toEqual({ bust: 0.73, halfBody: 0.85 });
    expect(defaultCutRatios(0.62)).toEqual({ bust: 0.65, halfBody: 0.85 });
  });

  it('o piso que já é um valor de 2 casas não sobe (0,69 + 0,03 é 0,72, e não 0,73)', () => {
    expect(defaultCutRatios(0.69).bust).toBe(0.72);
    expect(defaultCutRatios(0.22)).toEqual({ bust: 0.44, halfBody: 0.7 });
  });

  it('a linha padrão nunca fica acima da faixa da linha, em nenhum pescoço de 0,12 a 0,85', () => {
    for (let neck = 0.12; neck <= 0.85; neck += 0.0013) {
      const ratio = Math.round(neck * 1e4) / 1e4;
      const { bust, halfBody } = defaultCutRatios(ratio);
      expect(bust).toBeGreaterThanOrEqual(cutMinRatioOf(ratio));
      expect(halfBody).toBeGreaterThanOrEqual(cutMinRatioOf(ratio));
    }
  });
});
