import type { AlphaMask } from './spot-character-mask';
import type { RowSpan } from './spot-character-figure';

/** Máscara com uma silhueta por linha (`null` = linha vazia): a figura de teste sem passar por imagem. */
export function maskOfSpans(width: number, spans: Array<RowSpan | null>): AlphaMask {
  const data = new Uint8Array(width * spans.length);
  spans.forEach((span, y) => {
    if (span) data.fill(255, y * width + span[0], y * width + span[1]);
  });
  return { width, height: spans.length, data };
}

/** `count` linhas centradas de largura `wide` numa figura de `width` px. */
export function centered(width: number, wide: number, count: number): Array<RowSpan | null> {
  const left = Math.floor((width - wide) / 2);
  return Array.from({ length: count }, () => [left, left + wide] as RowSpan);
}

/** Figura com uma linha por largura de `widths`, cada uma centrada em `width` px (`null` = linha vazia). */
export function maskOfWidths(width: number, widths: Array<number | null>): AlphaMask {
  return maskOfSpans(
    width,
    widths.map((wide) => (wide === null ? null : centered(width, wide, 1)[0])),
  );
}

/**
 * Figura de 1000 linhas e 600 px de largura: cabeça (linhas 0 a `neckFrom - 1`), pescoço de `neckRows` linhas e corpo
 * até a última. O meio do pescoço cai em `neckFrom + floor((neckRows - 1) / 2)`.
 */
export function figureWithNeck(args: {
  neckFrom: number;
  neckRows: number;
  headWide?: number;
  neckWide?: number;
  bodyWide?: number;
}): AlphaMask {
  const { neckFrom, neckRows, headWide = 360, neckWide = 120, bodyWide = 560 } = args;
  return maskOfSpans(600, [
    ...centered(600, headWide, neckFrom),
    ...centered(600, neckWide, neckRows),
    ...centered(600, bodyWide, 1000 - neckFrom - neckRows),
  ]);
}
