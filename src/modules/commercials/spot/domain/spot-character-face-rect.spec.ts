import { faceRectOf } from './spot-character-face-rect';
import { analyzeFigure } from './spot-character-figure';
import { figureWithNeck } from './spot-character-mask.testutil';

const farmer = analyzeFigure(figureWithNeck({ neckFrom: 201, neckRows: 40 }));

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
