import { highlightSourceOf } from './spot-canvas.highlight-source';

describe('highlightSourceOf (C-12)', () => {
  it('sem highlightSrc o destaque lê a arte', () => {
    expect(highlightSourceOf({ artSrc: 'http://x/art.png' })).toBe('http://x/art.png');
  });

  it('com highlightSrc lê os pixels dele, e a arte fica só para o fundo do quadro', () => {
    const props = { artSrc: 'http://x/art.png', highlightSrc: 'http://x/flat.png' };
    expect(highlightSourceOf(props)).toBe('http://x/flat.png');
    expect(props.artSrc).toBe('http://x/art.png');
  });
});
