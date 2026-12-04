import { clipBox, rectIntersectsFrame } from './spot-canvas.geometry';
import { SpotCanvasProps, spotCanvasPropsIssues } from './spot-canvas.props';

/** Quadro de 1080 × 1920 (9:16) e um personagem com alfa por cima da arte (change 61, D-18 e D-10). */
const base = (over: Partial<SpotCanvasProps> = {}): SpotCanvasProps => ({
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 30,
  artSrc: 'http://x/art.png',
  clip: {
    src: 'http://x/clip.webm',
    region: { x: 0, y: 0, w: 1080, h: 1920 },
    placement: { x: 0, y: 0, w: 1080, h: 1920 },
    featherPx: 24,
    feather: { left: false, top: false, right: false, bottom: false },
  },
  audioSrc: 'http://x/a.mp3',
  layers: [],
  highlights: [],
  background: 'none',
  vignette: false,
  ...over,
});
const withClip = (extra: object, over: Partial<SpotCanvasProps> = {}) =>
  base({ ...over, clip: { ...(base().clip as object), ...extra } as SpotCanvasProps['clip'] });

describe('camada do personagem no SpotCanvas (clip.alpha e clip.box)', () => {
  it('personagem saindo da borda: y + h de 2016 px num quadro de 1920 px não acusa nada', () => {
    const props = withClip({ alpha: true, box: { x: 100, y: 1216, w: 600, h: 800 } });
    expect(spotCanvasPropsIssues(props)).toEqual([]);
  });

  it('caixa toda fora (abaixo, acima, à esquerda e à direita): "clipe fora do quadro"', () => {
    for (const box of [
      { x: 100, y: 1920, w: 600, h: 800 },
      { x: 100, y: -800, w: 600, h: 800 },
      { x: -600, y: 100, w: 600, h: 800 },
      { x: 1080, y: 100, w: 600, h: 800 },
    ]) {
      expect(spotCanvasPropsIssues(withClip({ alpha: true, box }))).toEqual([
        'clipe fora do quadro',
      ]);
    }
  });

  it('um pixel de dentro basta para a caixa valer', () => {
    const props = withClip({ alpha: true, box: { x: 1079, y: 1919, w: 600, h: 800 } });
    expect(spotCanvasPropsIssues(props)).toEqual([]);
  });

  it('caixa inválida (largura zero ou NaN) é recusada', () => {
    for (const box of [
      { x: 0, y: 0, w: 0, h: 800 },
      { x: 0, y: 0, w: 600, h: Number.NaN },
    ]) {
      expect(spotCanvasPropsIssues(withClip({ alpha: true, box }))).toEqual([
        'caixa do clipe inválida',
      ]);
    }
  });

  it('grande: 0,9 da altura do quadro é aceito, sem o teto de 0,65', () => {
    const props = withClip({ alpha: true, box: { x: 0, y: 192, w: 1080, h: 1728 } });
    expect(spotCanvasPropsIssues(props)).toEqual([]);
  });

  it('outras caixas fora: o clipe sem alfa e a camada de cobertura seguem recusados como hoje', () => {
    const outside = { x: 100, y: 1216, w: 600, h: 800 };
    expect(spotCanvasPropsIssues(withClip({ box: outside }))).toEqual([
      'caixa do clipe fora do quadro',
    ]);
    expect(spotCanvasPropsIssues(withClip({ alpha: true, region: outside }))).toEqual([
      'região do clipe fora do quadro',
    ]);
    const layer = { id: 'l1', source: 'art_pixels' as const, box: outside };
    expect(spotCanvasPropsIssues(base({ layers: [layer] }))).toEqual(['camada l1 fora do quadro']);
    const highlight = {
      id: 'h1',
      box: outside,
      fromFrame: 0,
      toFrame: 10,
      color: '#f00',
      thickness: 4,
    };
    expect(spotCanvasPropsIssues(base({ highlights: [highlight] }))).toEqual([
      'destaque h1 fora do quadro',
    ]);
  });

  it('sem alpha nem box: as props de hoje seguem válidas', () => {
    expect(spotCanvasPropsIssues(base())).toEqual([]);
  });
});

describe('clipBox e rectIntersectsFrame', () => {
  const size = { width: 100, height: 200 };
  it('a caixa é a do clipe, ou a região quando não há', () => {
    const region = { x: 1, y: 2, w: 3, h: 4 };
    expect(clipBox({ region })).toBe(region);
    const box = { x: 5, y: 6, w: 7, h: 8 };
    expect(clipBox({ region, box })).toBe(box);
  });

  it('encostar na borda sem entrar não conta como dentro', () => {
    expect(rectIntersectsFrame({ x: 0, y: 200, w: 10, h: 10 }, size)).toBe(false);
    expect(rectIntersectsFrame({ x: 100, y: 0, w: 10, h: 10 }, size)).toBe(false);
    expect(rectIntersectsFrame({ x: -10, y: 0, w: 10, h: 10 }, size)).toBe(false);
    expect(rectIntersectsFrame({ x: 99, y: 199, w: 10, h: 10 }, size)).toBe(true);
  });
});

describe('plano da frente (foreground)', () => {
  it('sem plano da frente (null ou ausente) as props são válidas, como hoje', () => {
    expect(spotCanvasPropsIssues(base())).toEqual([]);
    expect(spotCanvasPropsIssues(base({ foreground: null }))).toEqual([]);
  });

  it('com imagem, válidas; sem a imagem, "plano da frente sem imagem"', () => {
    expect(spotCanvasPropsIssues(base({ foreground: { src: 'http://x/f.png' } }))).toEqual([]);
    expect(spotCanvasPropsIssues(base({ foreground: { src: '' } }))).toEqual([
      'plano da frente sem imagem',
    ]);
  });
});
