import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import type { RawFrame } from './spot-canvas-raw-frame.testutil';

/** Soma da diferença dos três canais a partir da qual um pixel conta como "mudado" pelo clipe. */
const CHANGED = 120;

/**
 * Menor retângulo que contém os pixels do quadro que diferem da arte (o personagem opaco desenhado por cima),
 * ou `null` se nenhum difere. Serve para comparar onde o Remotion e o mock puseram o personagem.
 */
export function changedBox(frame: RawFrame, art: RawFrame): PxRect | null {
  let minX = frame.width;
  let minY = frame.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const at = (y * frame.width + x) * 3;
      const delta =
        Math.abs(frame.data[at] - art.data[at]) +
        Math.abs(frame.data[at + 1] - art.data[at + 1]) +
        Math.abs(frame.data[at + 2] - art.data[at + 2]);
      if (delta < CHANGED) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
