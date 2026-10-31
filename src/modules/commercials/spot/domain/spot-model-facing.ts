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

/**
 * Cor mediana (por canal) do anel de borda: a borda externa da imagem, ou, com `inner`, o anel de
 * 2 px logo FORA desse retângulo (cor lisa que substitui um bloco coberto sem trazer o texto dele).
 */
export function medianBorderColor(image: RawImage, inner?: PxBox): [number, number, number] {
  const { data, width, height, channels } = image;
  const channelsOut: number[][] = [[], [], []];
  const ring = 2;
  const take = (x: number, y: number) => {
    const at = (y * width + x) * channels;
    for (let c = 0; c < 3; c++) channelsOut[c].push(data[at + c]);
  };
  if (!inner) {
    for (let x = 0; x < width; x++) {
      take(x, 0);
      take(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      take(0, y);
      take(width - 1, y);
    }
  } else {
    const x0 = clamp(inner.left - ring, 0, width - 1);
    const y0 = clamp(inner.top - ring, 0, height - 1);
    const x1 = clamp(inner.left + inner.width + ring - 1, 0, width - 1);
    const y1 = clamp(inner.top + inner.height + ring - 1, 0, height - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const inside =
          x >= inner.left &&
          x < inner.left + inner.width &&
          y >= inner.top &&
          y < inner.top + inner.height;
        if (!inside) take(x, y);
      }
    }
  }
  if (channelsOut[0].length === 0) return [255, 255, 255];
  return [median(channelsOut[0]), median(channelsOut[1]), median(channelsOut[2])];
}
