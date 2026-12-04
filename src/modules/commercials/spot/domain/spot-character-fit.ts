import { SPOT_PIECE_SIZE, SpotPieceFormat } from './spot-piece-layout';
import type { FigureBand, SpotCharacterFigure } from './spot-character-figure';
import { SPOT_CHARACTER_BANDS } from './spot-character-figure';
import type { SpotComposeFraming, SpotComposeRect } from './spot-compose-descriptor';

/**
 * A figura recortada dentro do retângulo do bloco (change 61, D-2, D-7, D-9): a largura da figura cortada na linha, o
 * tamanho mínimo pela escala do inteiro e a caixa do rosto na peça. Pura; a tela repete a mesma conta.
 */

/** Meio corpo e busto mostram a figura só até a linha do corte; inteiro e cortado na borda, a figura toda. */
export function isCutFraming(framing: SpotComposeFraming): boolean {
  return framing === 'half_body' || framing === 'bust';
}

/** Quantas faixas (da primeira) a linha do corte atravessa: `ceil(ratio × 100)`, sem o erro de ponto flutuante. */
export function cutBandCount(ratio: number): number {
  return Math.min(
    SPOT_CHARACTER_BANDS,
    Math.max(1, Math.ceil(ratio * SPOT_CHARACTER_BANDS - 1e-9)),
  );
}

/**
 * Esquerda e direita (frações da largura da figura) da figura cortada em `ratio`: a união das faixas de 0 a
 * `cutBandCount(ratio) - 1`; sem `ratio`, a figura toda. `null` quando as faixas não têm pixel.
 */
export function cutSpanOf(bands: FigureBand[], ratio: number | null): [number, number] | null {
  const count = ratio === null ? bands.length : cutBandCount(ratio);
  let span: [number, number] | null = null;
  for (const band of bands.slice(0, count)) {
    if (band) span = span ? [Math.min(span[0], band[0]), Math.max(span[1], band[1])] : [...band];
  }
  return span;
}

/**
 * O menor tamanho do personagem, em % da peça (D-7): a escala nunca fica menor que a do inteiro com `floorPct` de
 * altura. Inteiro e cortado na borda medem a altura (o piso); meio corpo e busto medem a largura da figura cortada
 * nessa escala, e nunca menos que o piso.
 */
export function characterMinPct(args: {
  figure: Pick<SpotCharacterFigure, 'width' | 'height' | 'bands'>;
  framing: SpotComposeFraming;
  cutRatio: number | null;
  format: SpotPieceFormat;
  floorPct: number;
}): number {
  const { figure, framing, cutRatio, format, floorPct } = args;
  if (!isCutFraming(framing)) return floorPct;
  const span = cutSpanOf(figure.bands, cutRatio);
  if (!span) return floorPct;
  const piece = SPOT_PIECE_SIZE[format];
  const widthOverHeight = ((span[1] - span[0]) * figure.width) / figure.height;
  const pct = (floorPct * piece.heightPx * widthOverHeight) / piece.widthPx;
  return Math.max(floorPct, Math.round(pct * 1e6) / 1e6);
}

/**
 * A caixa do rosto em frações da peça, dado o retângulo do bloco. O retângulo cobre a figura inteira (inteiro e
 * cortado) ou só a parte de cima, até a linha do corte, e sem as laterais vazias (meio corpo e busto).
 */
export function faceRectOf(args: {
  figure: Pick<SpotCharacterFigure, 'face' | 'bands'>;
  framing: SpotComposeFraming;
  cutRatio: number | null;
  rect: SpotComposeRect;
}): SpotComposeRect {
  const { figure, framing, rect } = args;
  const ratio = isCutFraming(framing) ? args.cutRatio : null;
  const [left, right] = (ratio !== null && cutSpanOf(figure.bands, ratio)) || [0, 1];
  const shown = ratio ?? 1;
  const { face } = figure;
  return {
    x: rect.x + ((face.x - left) / (right - left)) * rect.w,
    y: rect.y + (face.y / shown) * rect.h,
    w: (face.w / (right - left)) * rect.w,
    h: (face.h / shown) * rect.h,
  };
}
