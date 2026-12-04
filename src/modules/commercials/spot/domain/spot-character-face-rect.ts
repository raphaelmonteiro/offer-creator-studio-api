import { figureWindowOf } from './spot-character-figure-window';
import type { SpotCharacterFigure } from './spot-character-figure';
import type { SpotComposeFraming, SpotComposeRect } from './spot-compose-descriptor';

/**
 * A caixa do rosto em frações da peça, dado o retângulo do bloco (change 61, D-9). O retângulo cobre a figura inteira
 * (inteiro e cortado) ou só a parte de cima, até a linha do corte, e sem as laterais vazias (meio corpo e busto).
 */
export function faceRectOf(args: {
  figure: Pick<SpotCharacterFigure, 'face' | 'bands'>;
  framing: SpotComposeFraming;
  cutRatio: number | null;
  rect: SpotComposeRect;
}): SpotComposeRect {
  const { figure, framing, cutRatio, rect } = args;
  const { left, right, shown } = figureWindowOf(figure.bands, framing, cutRatio);
  const { face } = figure;
  return {
    x: rect.x + ((face.x - left) / (right - left)) * rect.w,
    y: rect.y + (face.y / shown) * rect.h,
    w: (face.w / (right - left)) * rect.w,
    h: (face.h / shown) * rect.h,
  };
}
