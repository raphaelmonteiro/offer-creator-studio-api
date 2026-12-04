import { composedEnginePlacement } from './spot-composed-engine-placement';
import { ratioOfLabel } from './spot-model-facing';

const RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'].map(ratioOfLabel);
const FIGURES = [
  { width: 612, height: 506 },
  { width: 612, height: 1150 },
  { width: 300, height: 1000 },
  { width: 1500, height: 400 },
  { width: 1, height: 1 },
];

describe('composedEnginePlacement (a figura na imagem do motor)', () => {
  it('a figura de 60 × 80 numa imagem 1:1: 89 × 89, a figura a 90 % da altura, centrada e na borda de baixo', () => {
    expect(composedEnginePlacement({ width: 60, height: 80 }, 1)).toEqual({
      canvas: { width: 89, height: 89 },
      box: { left: 15, top: 9, width: 60, height: 80 },
    });
  });

  it('numa razão estreita a figura encolhe até caber na largura', () => {
    const { canvas, box } = composedEnginePlacement({ width: 80, height: 160 }, 9 / 21);
    expect(canvas).toEqual({ width: 76, height: 178 });
    expect(box).toEqual({ left: 0, top: 26, width: 76, height: 152 });
  });

  describe.each(FIGURES)('figura %j', (figure) => {
    it.each(RATIOS)(
      'razão %d: dentro da imagem, na borda de baixo, centrada, sem passar de 90 %',
      (ratio) => {
        const { canvas, box } = composedEnginePlacement(figure, ratio);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.left + box.width).toBeLessThanOrEqual(canvas.width);
        expect(box.top + box.height).toBe(canvas.height);
        expect(Math.abs(box.left * 2 + box.width - canvas.width)).toBeLessThanOrEqual(1);
        expect(box.height).toBeLessThanOrEqual(canvas.height * 0.9 + 1);
        expect(box.width / box.height).toBeCloseTo(figure.width / figure.height, 0);
      },
    );
  });
});
