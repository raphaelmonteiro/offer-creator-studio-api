import * as sharp from 'sharp';
import { SPOT_PIECE_SIZE, SpotPieceFormat } from '../domain/spot-piece-layout';

/** Um retângulo pintado na arte de teste, em px da peça. */
export interface ArtRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  alpha?: number;
}

const rgbOf = (hex: string) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});

const colored = (width: number, height: number, hex: string, alpha: number) =>
  sharp({ create: { width, height, channels: 4, background: { ...rgbOf(hex), alpha } } });

/**
 * Uma PNG de teste do tamanho do formato: o fundo de uma cor só (`alpha` 1 é opaco, 0 é transparente) com retângulos
 * pintados por cima. `size` troca as dimensões (para a recusa de tamanho).
 */
export async function composedPng(
  format: SpotPieceFormat,
  base: { color: string; alpha?: number },
  rects: ArtRect[] = [],
  size?: { width: number; height: number },
): Promise<Buffer> {
  const { widthPx, heightPx } = SPOT_PIECE_SIZE[format];
  const width = size?.width ?? widthPx;
  const height = size?.height ?? heightPx;
  const overlays = await Promise.all(
    rects.map(async (rect) => ({
      input: await colored(rect.w, rect.h, rect.color, rect.alpha ?? 1)
        .png()
        .toBuffer(),
      left: rect.x,
      top: rect.y,
    })),
  );
  return colored(width, height, base.color, base.alpha ?? 1)
    .composite(overlays)
    .png()
    .toBuffer();
}

/** O plano de trás de teste: opaco, da cor do fundo do descritor de teste (#0E7A3B). */
export const backPlane = (format: SpotPieceFormat, rects: ArtRect[] = []) =>
  composedPng(format, { color: '#0E7A3B' }, rects);

/** O plano da frente de teste: transparente, com os retângulos opacos por cima. */
export const frontPlane = (format: SpotPieceFormat, rects: ArtRect[] = []) =>
  composedPng(format, { color: '#000000', alpha: 0 }, rects);
