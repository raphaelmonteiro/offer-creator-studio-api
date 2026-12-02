import { spotCanvasPropsIssues } from '../../spot-canvas/spot-canvas.props';
import { buildSpotCanvasProps } from './spot-canvas-props';
import { SpotDocument } from './spot-document';

const region = (
  id: string,
  kind: string,
  box: object,
  offerBeatId: string | null,
  source = 'art_pixels',
) => ({
  id,
  kind,
  box,
  offerBeatId,
  layer:
    source === 'text'
      ? {
          source,
          textStyle: {
            fontFamily: 'DejaVu Sans',
            weight: 700,
            colorHex: '#000',
            bgHex: '#fff',
            align: 'center',
          },
        }
      : { source },
});
const doc = (over: Record<string, unknown> = {}) =>
  ({
    art: { kind: 'upload', widthPx: 1080, heightPx: 1350 },
    mode: 'over_art',
    beats: [
      { id: 'o1', kind: 'offer', snapshot: { name: 'Arroz', price: '24,90' } },
      { id: 'o2', kind: 'offer', snapshot: { name: 'Feijão Carioca', price: '7,49' } },
    ],
    region: { x: 0, y: 0, w: 0.47, h: 0.34 },
    coverage: {
      regions: [
        region('p1', 'price', { x: 0.1, y: 0.5, w: 0.2, h: 0.1 }, 'o1'),
        region('p2', 'price', { x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, 'o2', 'text'),
      ],
    },
    finish: { vignette: false, backgroundPreset: 'none', channel: null },
    ...over,
  }) as unknown as SpotDocument;
const compiled = {
  totalMs: 10000,
  highlights: [{ coverageRegionIds: ['p1'], fromMs: 1900, toMs: 3600 }],
};
const urls = { art: 'http://x/a.png', clip: 'http://x/c.mp4', audio: 'http://x/a.mp3' };

describe('camada de texto (R23)', () => {
  it('preço e nome saem do snapshot do beat ligado, nunca vazios', () => {
    const regions = [
      region('pp', 'price', { x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, 'o2', 'text'),
      region('nn', 'name', { x: 0.5, y: 0.65, w: 0.2, h: 0.1 }, 'o2', 'text'),
    ];
    const props = buildSpotCanvasProps({
      document: doc({ coverage: { regions } }),
      compiled: { totalMs: 10000, highlights: [] },
      urls: { art: 'http://x/a.png', clip: 'http://x/c.mp4', audio: 'http://x/a.mp3' },
    });
    expect(props.layers.map((l) => l.text?.value)).toEqual(['R$ 7,49', 'Feijão Carioca']);
    expect(spotCanvasPropsIssues(props)).toEqual([]);
  });

  it('camada de texto com valor vazio é recusada antes do render (não apaga o preço da arte)', () => {
    const regions = [region('pp', 'price', { x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, null, 'text')];
    const props = buildSpotCanvasProps({
      document: doc({ coverage: { regions } }),
      compiled: { totalMs: 10000, highlights: [] },
      urls: { art: 'http://x/a.png', clip: 'http://x/c.mp4', audio: 'http://x/a.mp3' },
    });
    expect(props.layers[0].text?.value).toBe('');
    expect(spotCanvasPropsIssues(props).join(' ')).toContain('camada pp sem texto');
  });
});

describe('buildSpotCanvasProps', () => {
  it('sobre a arte: clipe na região (feather só nas bordas internas) e só camadas redesenhadas por código', () => {
    const props = buildSpotCanvasProps({ document: doc(), compiled, urls });
    expect(props).toMatchObject({ width: 1080, height: 1350, fps: 30, durationInFrames: 300 });
    expect(props.clip?.region).toEqual({ x: 0, y: 0, w: 508, h: 459 });
    expect(props.clip?.feather).toEqual({ left: false, top: false, right: true, bottom: true });
    expect(props.clip?.featherPx).toBe(24);
    expect(props.layers.map((l) => [l.id, l.source])).toEqual([['p2', 'text']]);
    expect(props.background).toBe('none');
    expect(props.vignette).toBe(false);
  });

  it('quadro cheio: o clipe cobre o quadro e todo bloco volta por cima, pixel-exato, com folga de 4 px', () => {
    const props = buildSpotCanvasProps({ document: doc({ mode: 'full_frame' }), compiled, urls });
    expect(props.clip?.region).toEqual({ x: 0, y: 0, w: 1080, h: 1350 });
    expect(props.clip?.feather).toEqual({ left: false, top: false, right: false, bottom: false });
    expect(props.layers.map((l) => l.id)).toEqual(['p1', 'p2']);
    expect(props.layers[0].box).toEqual({ x: 104, y: 671, w: 224, h: 143 });
  });

  it('destaque: caixa do bloco, janela de fala em quadros, 10 px de moldura', () => {
    const props = buildSpotCanvasProps({ document: doc(), compiled, urls });
    expect(props.highlights).toEqual([
      expect.objectContaining({
        box: { x: 108, y: 675, w: 216, h: 135 },
        fromFrame: 57,
        toFrame: 108,
        thickness: 10,
        color: '#E11D48',
      }),
    ]);
  });

  it('as props geradas são válidas; problemas são listados', () => {
    const props = buildSpotCanvasProps({ document: doc(), compiled, urls });
    expect(spotCanvasPropsIssues(props)).toEqual([]);
    expect(spotCanvasPropsIssues({ ...props, audioSrc: '', width: 1081 })).toEqual(
      expect.arrayContaining(['áudio sem URL', 'dimensões precisam ser pares']),
    );
    expect(
      spotCanvasPropsIssues({ ...props, highlights: [{ ...props.highlights[0], toFrame: 1 }] }),
    ).toEqual(expect.arrayContaining([expect.stringMatching(/intervalo vazio/)]));
  });

  it('efeitos só quando pedidos no documento (PNG enviado: nenhum por padrão)', () => {
    const props = buildSpotCanvasProps({
      document: doc({
        finish: { vignette: true, backgroundPreset: 'chroma_default', channel: null },
      }),
      compiled,
      urls,
    });
    expect(props.background).toBe('chroma_default');
    expect(props.vignette).toBe(true);
  });
});
