import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';

/** Cada canal de `actual` a no máximo `tolerance` de `expected` (o WebM e o H.264 não guardam a cor exata). */
export function expectNear(actual: number[], expected: number[], tolerance = 40): void {
  actual.forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThanOrEqual(tolerance));
}

/** As quatro bordas de `actual` a no máximo `tolerance` px das de `expected` (a diferença do Remotion para o mock). */
export function expectBoxNear(actual: PxRect | null, expected: PxRect, tolerance = 1): void {
  expect(actual).not.toBeNull();
  const edges = (r: PxRect) => [r.x, r.y, r.x + r.w, r.y + r.h];
  edges(actual as PxRect).forEach((v, i) =>
    expect(Math.abs(v - edges(expected)[i])).toBeLessThanOrEqual(tolerance),
  );
}
