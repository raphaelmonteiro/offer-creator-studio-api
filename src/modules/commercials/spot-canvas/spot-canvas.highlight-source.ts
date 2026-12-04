import type { SpotCanvasProps } from './spot-canvas.props';

/** Fonte dos pixels do destaque `lift`: `highlightSrc` quando as props o trazem, senão a arte (`artSrc`). */
export function highlightSourceOf(props: Pick<SpotCanvasProps, 'artSrc' | 'highlightSrc'>): string {
  return props.highlightSrc ?? props.artSrc;
}
