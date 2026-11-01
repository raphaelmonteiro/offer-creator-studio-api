import {
  clipPlacement,
  durationFrames,
  estimateTextEm,
  fitTextFontSize,
  TEXT_FIT_MARGIN,
  featherAlpha,
  featherEdges,
  featherPx,
  fractionToPx,
  growRect,
  highlightOpacity,
  highlightThickness,
  msToFrame,
  outputSize,
} from './spot-canvas.geometry';

describe('geometria do SpotCanvas', () => {
  it('a arte vai a 1:1 até 1920; acima disso reduz uniforme e os lados ficam pares', () => {
    expect(outputSize({ widthPx: 1080, heightPx: 1350 })).toEqual({
      width: 1080,
      height: 1350,
      scale: 1,
    });
    const big = outputSize({ widthPx: 3000, heightPx: 2000 });
    expect(big.width).toBe(1920);
    expect(big.height % 2).toBe(0);
    expect(outputSize({ widthPx: 1081, heightPx: 1351 }).width % 2).toBe(0);
  });

  it('feather = 24 px na base 1080 e proporcional; destaque = 10 px (mín. 4)', () => {
    expect(featherPx(1080)).toBe(24);
    expect(featherPx(540)).toBe(12);
    expect(highlightThickness(1080)).toBe(10);
    expect(highlightThickness(200)).toBe(4);
  });

  it('região colada ao canto não tem feather nas bordas do quadro (esquerda e topo), só nas internas', () => {
    const size = { width: 1080, height: 1350 };
    const edges = featherEdges({ x: 0, y: 0, w: 508, h: 460 }, size);
    expect(edges).toEqual({ left: false, top: false, right: true, bottom: true });
    expect(featherEdges({ x: 100, y: 100, w: 200, h: 200 }, size)).toEqual({
      left: true,
      top: true,
      right: true,
      bottom: true,
    });
  });

  it('rampa linear: 0+ na borda ativa, 1 a partir de `feather` px; borda seca fica opaca', () => {
    const edges = { left: false, top: false, right: true, bottom: true };
    const region = { w: 100, h: 100 };
    expect(featherAlpha({ x: 0, y: 0 }, region, edges, 24)).toBe(1);
    expect(featherAlpha({ x: 99, y: 10 }, region, edges, 24)).toBeCloseTo(1 / 24);
    expect(featherAlpha({ x: 76, y: 10 }, region, edges, 24)).toBe(1);
    expect(featherAlpha({ x: 99, y: 99 }, region, edges, 24)).toBeCloseTo(1 / 24);
  });

  it('fração → pixels e crescimento pela folga ficam dentro do quadro', () => {
    const size = { width: 1000, height: 1000 };
    expect(fractionToPx({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, size)).toEqual({
      x: 100,
      y: 100,
      w: 200,
      h: 200,
    });
    expect(growRect({ x: 2, y: 2, w: 10, h: 10 }, 4, size)).toEqual({ x: 0, y: 0, w: 16, h: 16 });
  });

  it('janela do clipe: sem janela cobre a região; com janela escala uniforme e desloca', () => {
    const region = { x: 0, y: 0, w: 500, h: 400 };
    expect(clipPlacement(region)).toEqual(region);
    const placed = clipPlacement(region, { scale: 1.02, dx: -5, dy: 3 });
    expect(placed.w / placed.h).toBeCloseTo(region.w / region.h, 1);
    expect(placed.x).toBeLessThan(0);
  });

  it('duração em quadros arredonda para cima; destaque entra e sai em poucos quadros', () => {
    expect(durationFrames(18181)).toBe(546);
    expect(msToFrame(9200)).toBe(276);
    expect(highlightOpacity(10, 20, 80)).toBe(0);
    expect(highlightOpacity(20, 20, 80)).toBeCloseTo(0.25);
    expect(highlightOpacity(50, 20, 80)).toBe(1);
    expect(highlightOpacity(79, 20, 80)).toBeCloseTo(0.25);
    expect(highlightOpacity(80, 20, 80)).toBe(0);
  });
});

describe('fit do texto desenhado por código (O22, QA-r3)', () => {
  it('"R$ 1,79" em caixa estreita (QA: ~130 x 58 px): cabe na largura com a margem', () => {
    const box = { w: 130, h: 58 };
    const fs = fitTextFontSize(box, 'R$ 1,79', 900);
    expect(estimateTextEm('R$ 1,79', 900) * fs).toBeLessThanOrEqual(box.w * (1 - TEXT_FIT_MARGIN));
    // a fórmula antiga (largura / (caracteres x 0,62)) dava 30 px e estourava a caixa
    expect(fs).toBeLessThan(Math.floor(box.w / (7 * 0.62)));
  });

  it('caixa larga e baixa: a altura manda (70 %); texto maior encolhe; mínimo 8 px', () => {
    expect(fitTextFontSize({ w: 600, h: 40 }, 'R$ 9,99', 700)).toBe(28);
    const short = fitTextFontSize({ w: 200, h: 100 }, 'R$ 9', 700);
    const long = fitTextFontSize({ w: 200, h: 100 }, 'R$ 1.299,90', 700);
    expect(long).toBeLessThan(short);
    expect(fitTextFontSize({ w: 10, h: 10 }, 'R$ 1.299,90', 900)).toBe(8);
  });

  it('peso mais pesado ocupa mais: 900 > 700 > 400 em "em"', () => {
    const [a, b, c] = [900, 700, 400].map((w) => estimateTextEm('R$ 24,90', w));
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });
});
