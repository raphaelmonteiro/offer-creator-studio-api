import {
  composedEngineWindow,
  SPOT_ENGINE_FIGURE_HEIGHT,
  SPOT_ENGINE_SIDE_GAP,
} from './spot-composed-engine-window';
import { HEDRA_ASPECT_RATIOS } from './spot-hedra-aspect-ratios.testutil';

describe('composedEngineWindow: a razão da imagem do motor e o espaço da figura (62, 1.22; D-32 e D-33)', () => {
  it.each<[string, number, string, number]>([
    ['busto do B3 (3.8)', 1.129, '16:9', 0.572],
    ['busto de ombros largos', 1.344, '21:9', 0.518],
    ['meio corpo do kit', 0.813, '4:3', 0.549],
    ['busto do Fazendeiro', 0.9, '16:9', 0.456],
    ['busto estreito', 0.6, '1:1', 0.54],
    ['inteiro do kit (3.9)', 0.349, '9:16', 0.558],
    ['figura muito estreita', 0.25, '9:21', 0.525],
  ])(
    '%s (proporção %d): razão %s, figura a 90 %% da altura e fração %d da largura, folga de 20 %% ou mais',
    (_name, aspect, label, widthShare) => {
      const window = composedEngineWindow(aspect, HEDRA_ASPECT_RATIOS);

      expect(window.label).toBe(label);
      expect(window.figureHeight).toBe(SPOT_ENGINE_FIGURE_HEIGHT);
      expect(window.figureWidth).toBeCloseTo(widthShare, 3);
      expect((1 - window.figureWidth) / 2).toBeGreaterThanOrEqual(SPOT_ENGINE_SIDE_GAP - 1e-9);
    },
  );

  it.each<[number, string]>([
    [0.285, '9:21'],
    [0.286, '9:16'],
    [0.375, '9:16'],
    [0.376, '3:4'],
    [0.5, '3:4'],
    [0.501, '1:1'],
    [0.666, '1:1'],
    [0.667, '4:3'],
    [0.888, '4:3'],
    [0.889, '16:9'],
    [1.185, '16:9'],
    [1.186, '21:9'],
    [1.556, '21:9'],
  ])('os degraus da tabela do design.md: a proporção %d vai em %s', (aspect, label) => {
    expect(composedEngineWindow(aspect, HEDRA_ASPECT_RATIOS).label).toBe(label);
  });

  it('a razão pedida é 1,5 vez a proporção: a proporção que a deixa igual a uma razão da lista escolhe essa razão (sem deriva de ponto flutuante)', () => {
    expect(composedEngineWindow(4 / 3 / 1.5, HEDRA_ASPECT_RATIOS).label).toBe('4:3');
    expect(composedEngineWindow(16 / 9 / 1.5, HEDRA_ASPECT_RATIOS).label).toBe('16:9');
    expect(composedEngineWindow(1 / 1.5, HEDRA_ASPECT_RATIOS).label).toBe('1:1');
    expect(composedEngineWindow(21 / 9 / 1.5, HEDRA_ASPECT_RATIOS).label).toBe('21:9');
  });

  it('a lista fora de ordem dá a mesma razão: vale o valor, não a posição', () => {
    expect(composedEngineWindow(1.129, ['21:9', '9:16', '16:9', '1:1']).label).toBe('16:9');
    expect(composedEngineWindow(1.129, [...HEDRA_ASPECT_RATIOS].reverse()).label).toBe('16:9');
  });

  it('duas razões de mesmo valor: vale a primeira da lista', () => {
    expect(composedEngineWindow(1.129, ['32:18', '16:9', '1:1']).label).toBe('32:18');
    expect(composedEngineWindow(1.129, ['1:1', '16:9', '32:18']).label).toBe('16:9');
  });

  it('nenhuma razão dá a folga (proporção 2,5): a mais larga, a figura encolhe até 60 % da largura e a 56 % da altura', () => {
    const window = composedEngineWindow(2.5, HEDRA_ASPECT_RATIOS);

    expect(window.label).toBe('21:9');
    expect(window.ratio).toBeCloseTo(21 / 9, 10);
    expect(window.figureWidth).toBeCloseTo(0.6, 10);
    expect(window.figureHeight).toBeCloseTo(0.56, 10);
  });

  it('nenhuma razão dá a folga, com a mais larga repetida na lista: a primeira dela', () => {
    expect(composedEngineWindow(2.5, ['21:9', '1:1', '42:18']).label).toBe('21:9');
    expect(composedEngineWindow(2.5, ['42:18', '1:1', '21:9']).label).toBe('42:18');
  });

  it('lista de uma razão só: é a razão, com a figura a 90 % da altura se cabe e encolhida se não', () => {
    const fits = composedEngineWindow(0.5, ['1:1']);
    const tooWide = composedEngineWindow(2, ['1:1']);

    expect(fits).toMatchObject({ label: '1:1', ratio: 1, figureHeight: SPOT_ENGINE_FIGURE_HEIGHT });
    expect(fits.figureWidth).toBeCloseTo(0.45, 10);
    expect(tooWide.label).toBe('1:1');
    expect(tooWide.figureHeight).toBeCloseTo(0.3, 10);
    expect(tooWide.figureWidth).toBeCloseTo(0.6, 10);
  });

  it.each<[string, string[] | null]>([
    ['null', null],
    ['lista vazia', []],
  ])(
    'motor sem razões aceitas (%s): a razão é 1,5 vez a proporção, sem rótulo, a figura a 90 %% da altura e a 60 %% da largura',
    (_name, ratios) => {
      const window = composedEngineWindow(1.129, ratios);

      expect(window.label).toBeNull();
      expect(window.ratio).toBeCloseTo(1.6935, 4);
      expect(window.figureHeight).toBe(SPOT_ENGINE_FIGURE_HEIGHT);
      expect(window.figureWidth).toBeCloseTo(0.6, 10);
    },
  );

  it('a largura da figura nunca passa de 60 % da imagem, em qualquer proporção, lista e motor sem lista', () => {
    for (const ratios of [HEDRA_ASPECT_RATIOS, ['1:1'], ['9:21'], null]) {
      for (let aspect = 0.2; aspect <= 3.0001; aspect += 0.01) {
        const window = composedEngineWindow(aspect, ratios);

        expect(window.figureWidth).toBeLessThanOrEqual(1 - 2 * SPOT_ENGINE_SIDE_GAP + 1e-9);
        expect(window.figureHeight).toBeLessThanOrEqual(SPOT_ENGINE_FIGURE_HEIGHT);
      }
    }
  });
});
