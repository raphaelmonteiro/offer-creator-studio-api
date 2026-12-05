import type { RawImage } from '../../services/mc-body-tile-image';
import type { SpotComposeRect } from '../domain/spot-compose-descriptor';

/** Folga, em px, em volta dos blocos da frente: o desenho que sai disso, por mais pouco que seja, é de outra arte. */
export const SPOT_COMPOSED_ART_SLACK_PX = 4;
/** Alfa a partir do qual o pixel do plano da frente conta como desenhado (abaixo disso é a cauda do serrilhado). */
export const SPOT_COMPOSED_ART_DRAWN_ALPHA = 16;
/** Diferença máxima por canal entre o ponto livre da arte e a cor do fundo sólido. */
export const SPOT_COMPOSED_ART_COLOR_TOLERANCE = 3;

const alphaAt = (raw: RawImage, index: number) => raw.data[index * 4 + 3];

/** A imagem tem algum pixel que não é totalmente opaco. */
export function hasTransparency(raw: RawImage): boolean {
  for (let index = 0; index < raw.width * raw.height; index += 1) {
    if (alphaAt(raw, index) < 255) return true;
  }
  return false;
}

/** Máscara (1 byte por pixel, 1 dentro) da união dos retângulos, com a folga em volta, cortada na borda da imagem. */
export function rectsMask(
  rects: SpotComposeRect[],
  width: number,
  height: number,
  slackPx: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (const rect of rects) {
    const x0 = Math.max(0, Math.floor(rect.x * width - slackPx));
    const x1 = Math.min(width, Math.ceil((rect.x + rect.w) * width + slackPx));
    const y0 = Math.max(0, Math.floor(rect.y * height - slackPx));
    const y1 = Math.min(height, Math.ceil((rect.y + rect.h) * height + slackPx));
    for (let y = y0; y < y1; y += 1) mask.fill(1, y * width + x0, y * width + x1);
  }
  return mask;
}

/** Algum pixel desenhado (alfa a partir de `SPOT_COMPOSED_ART_DRAWN_ALPHA`) fora da máscara. */
export function drawnOutside(raw: RawImage, inside: Uint8Array): boolean {
  for (let index = 0; index < raw.width * raw.height; index += 1) {
    if (!inside[index] && alphaAt(raw, index) >= SPOT_COMPOSED_ART_DRAWN_ALPHA) return true;
  }
  return false;
}

/** O primeiro pixel (linha a linha) fora da máscara, ou `null` quando a máscara cobre a imagem toda. */
export function firstFreePixel(mask: Uint8Array, width: number): { x: number; y: number } | null {
  const index = mask.indexOf(0);
  return index < 0 ? null : { x: index % width, y: Math.floor(index / width) };
}

/** O pixel `(x, y)` está a até a tolerância por canal da cor `#RRGGBB`. */
export function pixelMatchesColor(
  raw: RawImage,
  point: { x: number; y: number },
  hex: string,
): boolean {
  const offset = (point.y * raw.width + point.x) * 4;
  return [1, 3, 5].every((at, channel) => {
    const wanted = parseInt(hex.slice(at, at + 2), 16);
    return Math.abs(raw.data[offset + channel] - wanted) <= SPOT_COMPOSED_ART_COLOR_TOLERANCE;
  });
}
