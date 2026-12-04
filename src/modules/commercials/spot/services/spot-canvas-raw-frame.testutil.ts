import * as sharp from 'sharp';

/** Quadro RGB24 cru (largura × altura × 3 bytes). */
export interface RawFrame {
  data: Buffer;
  width: number;
  height: number;
}

/** O PNG como quadro RGB24 cru (o canal alfa, se houver, é descartado). */
export async function rawFrameOf(png: Buffer): Promise<RawFrame> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** `[r, g, b]` do pixel (`x`, `y`). */
export function rgbAt(frame: RawFrame, x: number, y: number): number[] {
  const at = (y * frame.width + x) * 3;
  return [...frame.data.subarray(at, at + 3)];
}
