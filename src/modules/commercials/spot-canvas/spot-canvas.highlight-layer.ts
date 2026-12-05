import type { SpotCanvasHighlight } from './spot-canvas.props';

/**
 * Os destaques em dois grupos pela camada (change 62, D-24), cada um na ordem da lista: `under_clip` desenha logo depois da
 * arte e do brilho, antes do clipe (o personagem fica por cima); o resto, `over_clip` ou sem `layer`, desenha depois do
 * plano da frente e das camadas de cobertura, a ordem de hoje.
 */
export function highlightsByLayer(highlights: SpotCanvasHighlight[]): {
  under: SpotCanvasHighlight[];
  over: SpotCanvasHighlight[];
} {
  return {
    under: highlights.filter((h) => h.layer === 'under_clip'),
    over: highlights.filter((h) => h.layer !== 'under_clip'),
  };
}
