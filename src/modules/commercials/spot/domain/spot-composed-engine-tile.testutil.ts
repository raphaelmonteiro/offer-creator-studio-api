import { composedEnginePlacement } from './spot-composed-engine-placement';
import { SPOT_ENGINE_FIGURE_HEIGHT } from './spot-composed-engine-window';

/**
 * O tamanho da imagem que o motor recebeu no modo "Compor a peça", para uma figura de 300 × 600 na razão `ratio`, com a
 * figura a 90 % da altura (a conta de `composedEngineImage`): os testes do clipe falso só precisam da razão e do tamanho.
 */
export const engineTileOf = (ratio: number) =>
  composedEnginePlacement(
    { width: 300, height: 600 },
    { ratio, figureHeight: SPOT_ENGINE_FIGURE_HEIGHT, figureWidth: 1 },
  ).canvas;
