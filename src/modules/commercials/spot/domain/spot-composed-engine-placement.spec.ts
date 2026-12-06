import { composedEnginePlacement } from './spot-composed-engine-placement';
import { composedEngineWindow } from './spot-composed-engine-window';
import { HEDRA_ASPECT_RATIOS } from './spot-hedra-aspect-ratios.testutil';
const FIGURES = [
  { width: 612, height: 506 },
  { width: 612, height: 1150 },
  { width: 300, height: 1000 },
  { width: 1500, height: 400 },
  { width: 1, height: 1 },
];

describe('composedEnginePlacement (a figura na janela do motor)', () => {
  it('a figura de 54 × 90 (proporção 0,6) numa imagem 1:1: 100 × 100, a figura a 90 % da altura e a 54 % da largura, centrada e na borda de baixo', () => {
    expect(
      composedEnginePlacement(
        { width: 54, height: 90 },
        composedEngineWindow(0.6, HEDRA_ASPECT_RATIOS),
      ),
    ).toEqual({
      canvas: { width: 100, height: 100 },
      box: { left: 23, top: 10, width: 54, height: 90 },
    });
  });

  it('a figura de 500 × 200 (proporção 2,5, nenhuma razão dá a folga): 21:9 de 835 × 358, a figura no tamanho dela, a 60 % da largura e a 56 % da altura', () => {
    expect(
      composedEnginePlacement(
        { width: 500, height: 200 },
        composedEngineWindow(2.5, HEDRA_ASPECT_RATIOS),
      ),
    ).toEqual({
      canvas: { width: 835, height: 358 },
      box: { left: 168, top: 158, width: 500, height: 200 },
    });
  });

  it('a figura nunca cresce: a de 60 × 80 numa janela que lhe dá folga fica com 60 × 80 (a imagem de 89 × 89 deixaria 80,1 px de altura)', () => {
    const { box } = composedEnginePlacement(
      { width: 60, height: 80 },
      { ratio: 1, figureHeight: 0.9, figureWidth: 1 },
    );

    expect([box.width, box.height]).toEqual([60, 80]);
  });

  it('a figura mais larga que a proporção da janela encolhe junto, mantendo a proporção, e fica na borda de baixo', () => {
    const window = composedEngineWindow(1.129, HEDRA_ASPECT_RATIOS);
    const { canvas, box } = composedEnginePlacement({ width: 330, height: 285 }, window);

    expect([canvas.width, canvas.height]).toEqual([564, 317]);
    expect(box.width).toBeLessThanOrEqual(Math.round(564 * window.figureWidth));
    expect(box.width / box.height).toBeCloseTo(330 / 285, 1);
    expect(box.top + box.height).toBe(317);
  });

  describe.each(FIGURES)('figura %j', (figure) => {
    it.each([0.3, 0.6, 1, 1.129, 2.5])(
      'proporção %d do retângulo: dentro da imagem, na borda de baixo, centrada, sem passar da janela',
      (aspect) => {
        const window = composedEngineWindow(aspect, HEDRA_ASPECT_RATIOS);
        const { canvas, box } = composedEnginePlacement(figure, window);

        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.left + box.width).toBeLessThanOrEqual(canvas.width);
        expect(box.top + box.height).toBe(canvas.height);
        expect(Math.abs(box.left * 2 + box.width - canvas.width)).toBeLessThanOrEqual(1);
        // o `ceil` da altura da imagem garante que a figura cabe nos 90 % (ou menos) sem 1 px de folga de arredondamento
        expect(box.height).toBeLessThanOrEqual(canvas.height * window.figureHeight + 1e-9);
        expect(box.width).toBeLessThanOrEqual(figure.width);
        expect(box.height).toBeLessThanOrEqual(figure.height);
        expect(box.width).toBeLessThanOrEqual(Math.max(1, canvas.width * window.figureWidth + 1));
        expect(box.width / box.height).toBeCloseTo(figure.width / figure.height, 0);
      },
    );
  });
});
