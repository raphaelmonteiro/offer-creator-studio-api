import type { PxBox } from './spot-model-facing';

/** A figura ocupa esta fração da altura da imagem que o motor recebe (a mesma do `composite` de hoje). */
export const SPOT_ENGINE_FIGURE_HEIGHT = 0.9;

/**
 * Onde a figura do enquadramento fica na imagem do motor no modo "Compor a peça" (change 61, D-17): a imagem tem a razão
 * pedida (`canvasRatio`, largura / altura) e altura tal que a figura, a 90 % dela, não muda de escala; a figura fica
 * centrada e encostada na borda de baixo (a base do inteiro, ou a linha do corte do busto e do meio corpo). Se a figura
 * não cabe na largura, encolhe junto, mantendo a proporção. Pura.
 */
export function composedEnginePlacement(
  figure: { width: number; height: number },
  canvasRatio: number,
): { canvas: { width: number; height: number }; box: PxBox } {
  const canvasHeight = Math.ceil(figure.height / SPOT_ENGINE_FIGURE_HEIGHT);
  const canvasWidth = Math.round(canvasHeight * canvasRatio);
  const scale = Math.min(
    (canvasHeight * SPOT_ENGINE_FIGURE_HEIGHT) / figure.height,
    canvasWidth / figure.width,
  );
  const width = Math.max(1, Math.round(figure.width * scale));
  const height = Math.max(1, Math.round(figure.height * scale));
  return {
    canvas: { width: canvasWidth, height: canvasHeight },
    box: { left: Math.round((canvasWidth - width) / 2), top: canvasHeight - height, width, height },
  };
}
