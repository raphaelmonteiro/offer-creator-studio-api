import { SpotBox, SpotCoverageRegion } from './spot-document';
import { SPOT_REGION_GAP_PX } from './spot-region';

export interface PxBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RawImage {
  data: Buffer;
  width: number;
  height: number;
  channels: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Fração da arte → retângulo em pixels, dentro da imagem e com pelo menos 1 px. */
export function boxToPixels(box: SpotBox, art: { widthPx: number; heightPx: number }): PxBox {
  const left = clamp(Math.floor(box.x * art.widthPx + 1e-6), 0, art.widthPx - 1);
  const top = clamp(Math.floor(box.y * art.heightPx + 1e-6), 0, art.heightPx - 1);
  const right = clamp(Math.ceil((box.x + box.w) * art.widthPx - 1e-6), left + 1, art.widthPx);
  const bottom = clamp(Math.ceil((box.y + box.h) * art.heightPx - 1e-6), top + 1, art.heightPx);
  return { left, top, width: right - left, height: bottom - top };
}

/** Blocos cobertos em pixels, cada um crescido pela folga de 4 px (a mesma da validação da região). */
export function coveredPixelBoxes(
  regions: SpotCoverageRegion[],
  art: { widthPx: number; heightPx: number },
): PxBox[] {
  return regions.map((region) => {
    const base = boxToPixels(region.box, art);
    const left = clamp(base.left - SPOT_REGION_GAP_PX, 0, art.widthPx - 1);
    const top = clamp(base.top - SPOT_REGION_GAP_PX, 0, art.heightPx - 1);
    const right = clamp(base.left + base.width + SPOT_REGION_GAP_PX, left + 1, art.widthPx);
    const bottom = clamp(base.top + base.height + SPOT_REGION_GAP_PX, top + 1, art.heightPx);
    return { left, top, width: right - left, height: bottom - top };
  });
}

/**
 * Tela do motor: estende o recorte, SEM pixels vizinhos da arte (poderiam trazer texto), até a
 * razão suportada; o recorte fica centralizado e o resto é preenchimento sintético.
 */
export function extendedCanvas(
  crop: { width: number; height: number },
  targetRatio: number | null,
): { width: number; height: number; left: number; top: number } {
  const ratio = crop.width / crop.height;
  if (!targetRatio || Math.abs(ratio - targetRatio) < 1e-3) {
    return { width: crop.width, height: crop.height, left: 0, top: 0 };
  }
  const width = targetRatio > ratio ? Math.ceil(crop.height * targetRatio) : crop.width;
  const height = targetRatio > ratio ? crop.height : Math.ceil(crop.width / targetRatio);
  return {
    width,
    height,
    left: Math.floor((width - crop.width) / 2),
    top: Math.floor((height - crop.height) / 2),
  };
}

/** Razão "3:4" → 0,75. */
export function ratioOfLabel(label: string): number {
  const [w, h] = label.split(':').map(Number);
  return w / h;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Pixels (x, y) do anel: a borda externa da imagem ou os 2 px logo FORA de `inner`. */
function ringPixels(image: RawImage, inner?: PxBox): Array<[number, number]> {
  const { width, height } = image;
  const out: Array<[number, number]> = [];
  if (!inner) {
    for (let x = 0; x < width; x++) out.push([x, 0], [x, height - 1]);
    for (let y = 1; y < height - 1; y++) out.push([0, y], [width - 1, y]);
    return out;
  }
  const ring = 2;
  const x0 = clamp(inner.left - ring, 0, width - 1);
  const y0 = clamp(inner.top - ring, 0, height - 1);
  const x1 = clamp(inner.left + inner.width + ring - 1, 0, width - 1);
  const y1 = clamp(inner.top + inner.height + ring - 1, 0, height - 1);
  const inside = (x: number, y: number) =>
    x >= inner.left &&
    x < inner.left + inner.width &&
    y >= inner.top &&
    y < inner.top + inner.height;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) if (!inside(x, y)) out.push([x, y]);
  }
  return out;
}

/**
 * Cor mediana (por canal) do anel de borda: a borda externa da imagem, ou, com `inner`, o anel de
 * 2 px logo FORA desse retângulo (cor lisa que substitui um bloco coberto sem trazer o texto dele).
 */
export function medianBorderColor(image: RawImage, inner?: PxBox): [number, number, number] {
  const pixels = ringPixels(image, inner);
  if (pixels.length === 0) return [255, 255, 255];
  const channel = (c: number) =>
    median(pixels.map(([x, y]) => image.data[(y * image.width + x) * image.channels + c]));
  return [channel(0), channel(1), channel(2)];
}
