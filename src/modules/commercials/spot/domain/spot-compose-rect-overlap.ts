import type { SpotComposeRect } from './spot-compose-descriptor';

/** A área da interseção de dois retângulos em frações da peça (0 quando não se tocam ou só encostam na borda). */
export function rectOverlapArea(a: SpotComposeRect, b: SpotComposeRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
