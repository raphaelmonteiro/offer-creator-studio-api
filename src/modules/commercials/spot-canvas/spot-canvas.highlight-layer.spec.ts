import { highlightsByLayer } from './spot-canvas.highlight-layer';
import { SpotCanvasHighlight, SpotCanvasProps, spotCanvasPropsIssues } from './spot-canvas.props';

const highlight = (id: string, layer?: SpotCanvasHighlight['layer']): SpotCanvasHighlight => ({
  id,
  box: { x: 10, y: 10, w: 100, h: 50 },
  fromFrame: 10,
  toFrame: 40,
  color: '#E11D48',
  thickness: 10,
  ...(layer === undefined ? {} : { layer }),
});

const props = (highlights: SpotCanvasHighlight[]): SpotCanvasProps => ({
  width: 360,
  height: 450,
  fps: 30,
  durationInFrames: 300,
  artSrc: 'http://x/art.png',
  clip: null,
  audioSrc: 'http://x/audio.wav',
  layers: [],
  highlights,
  background: 'none',
  vignette: false,
});

describe('highlightsByLayer (D-24): o destaque desenha antes ou depois do clipe', () => {
  it('sem layer vale over_clip, a ordem de hoje: nada desenha antes do clipe', () => {
    const list = [highlight('a'), highlight('b', 'over_clip')];

    expect(highlightsByLayer(list)).toEqual({ under: [], over: list });
  });

  it('under_clip vai para antes do clipe e over_clip fica depois, cada grupo na ordem da lista', () => {
    const list = [
      highlight('a', 'under_clip'),
      highlight('b'),
      highlight('c', 'under_clip'),
      highlight('d', 'over_clip'),
    ];

    const { under, over } = highlightsByLayer(list);

    expect(under.map((h) => h.id)).toEqual(['a', 'c']);
    expect(over.map((h) => h.id)).toEqual(['b', 'd']);
  });
});

describe('layer do destaque em spotCanvasPropsIssues', () => {
  it.each([undefined, 'over_clip', 'under_clip'] as const)('layer %s é aceito', (layer) => {
    expect(spotCanvasPropsIssues(props([highlight('p1#0', layer)]))).toEqual([]);
  });

  it.each([['above'], [null], ['']])('layer %p é listado e o render não começa', (layer) => {
    const bad = highlight('p1#0', layer as 'over_clip');

    expect(spotCanvasPropsIssues(props([bad]))).toEqual([
      `destaque p1#0 com camada desconhecida (${String(layer)})`,
    ]);
  });
});
