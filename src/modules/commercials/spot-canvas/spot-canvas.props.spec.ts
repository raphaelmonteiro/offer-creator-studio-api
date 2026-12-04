import { SpotCanvasHighlight, SpotCanvasProps, spotCanvasPropsIssues } from './spot-canvas.props';

const highlight: SpotCanvasHighlight = {
  id: 'p1#0',
  box: { x: 10, y: 10, w: 100, h: 50 },
  fromFrame: 10,
  toFrame: 40,
  color: '#E11D48',
  thickness: 10,
};

const base = (over: Partial<SpotCanvasProps> = {}): SpotCanvasProps => ({
  width: 360,
  height: 450,
  fps: 30,
  durationInFrames: 300,
  artSrc: 'http://x/art.png',
  clip: null,
  audioSrc: 'http://x/audio.wav',
  layers: [],
  highlights: [highlight],
  background: 'none',
  vignette: false,
  ...over,
});

describe('estilo do destaque (D-19)', () => {
  it('sem style vale frame: as props de hoje seguem válidas', () => {
    expect(spotCanvasPropsIssues(base())).toEqual([]);
  });

  it.each(['frame', 'lift'] as const)('style %s é aceito', (style) => {
    expect(spotCanvasPropsIssues(base({ highlights: [{ ...highlight, style }] }))).toEqual([]);
  });

  it('style desconhecido é listado e o render não começa', () => {
    const props = base({ highlights: [{ ...highlight, style: 'glow' as 'lift' }] });
    expect(spotCanvasPropsIssues(props)).toEqual(['destaque p1#0 com estilo desconhecido (glow)']);
  });

  it('style nulo também é listado (nulo não vale como ausente)', () => {
    const props = base({ highlights: [{ ...highlight, style: null as unknown as 'lift' }] });
    expect(spotCanvasPropsIssues(props)).toHaveLength(1);
  });
});

describe('fonte dos pixels do destaque (C-12)', () => {
  it('ausente é válida (vale artSrc)', () => {
    expect(spotCanvasPropsIssues(base())).toEqual([]);
  });

  it('com URL é válida', () => {
    expect(spotCanvasPropsIssues(base({ highlightSrc: 'http://x/flat.png' }))).toEqual([]);
  });

  it.each(['', null])('highlightSrc %p é listado', (value) => {
    const props = base({ highlightSrc: value as string });
    expect(spotCanvasPropsIssues(props)).toEqual(['fonte do destaque (highlightSrc) vazia']);
  });
});
