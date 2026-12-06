import type { ComposedEngineWindow } from './spot-composed-engine-window';
import type { PxBox } from './spot-model-facing';

/**
 * Onde a figura do enquadramento fica na imagem do motor no modo "Compor a peça" (change 61, D-17; change 62, D-32): a
 * imagem tem a razão da janela (`composedEngineWindow`) e altura tal que a figura, na escala em que está, ocupa a fração
 * da altura que a janela dá (0,9, ou menos); a figura fica centrada e encostada na borda de baixo (a base do inteiro, ou
 * a linha do corte do busto e do meio corpo). Ela cabe dentro da caixa da janela: se a figura real for mais larga que a
 * proporção do retângulo, encolhe junto, mantendo a proporção; nunca cresce. Pura.
 */
export function composedEnginePlacement(
  figure: { width: number; height: number },
  window: Pick<ComposedEngineWindow, 'ratio' | 'figureHeight' | 'figureWidth'>,
): { canvas: { width: number; height: number }; box: PxBox } {
  const canvasHeight = Math.ceil(figure.height / window.figureHeight);
  const canvasWidth = Math.round(canvasHeight * window.ratio);
  const scale = Math.min(1, (canvasWidth * window.figureWidth) / figure.width);
  const width = Math.max(1, Math.round(figure.width * scale));
  const height = Math.max(1, Math.round(figure.height * scale));
  return {
    canvas: { width: canvasWidth, height: canvasHeight },
    box: { left: Math.round((canvasWidth - width) / 2), top: canvasHeight - height, width, height },
  };
}
