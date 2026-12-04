import { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { buildSpotCanvasProps } from '../domain/spot-canvas-props';
import { SpotDocument } from '../domain/spot-document';
import { TEST_ART_SIZE } from './spot-canvas-test-art.testutil';

/** Os três modos de hoje do spot, por `art.kind` e `mode` do documento. */
export type PixelMode = 'upload' | 'generated' | 'chroma';

/** Quadros da janela do destaque (57 a 108): antes, entrada (0,5), pleno e depois. */
export const PIXEL_FRAMES = [30, 58, 80, 150] as const;

const region = (id: string, box: object, offerBeatId: string, layer: object) => ({
  id,
  kind: 'price',
  box,
  offerBeatId,
  layer,
});

const textLayer = {
  source: 'text',
  textStyle: {
    fontFamily: 'DejaVu Sans',
    weight: 700,
    colorHex: '#111111',
    bgHex: '#FFE600',
    align: 'center',
  },
};

function documentOf(mode: PixelMode): SpotDocument {
  return {
    art: { kind: mode, widthPx: TEST_ART_SIZE.width, heightPx: TEST_ART_SIZE.height },
    mode: mode === 'generated' ? 'full_frame' : 'over_art',
    beats: [
      { id: 'o1', kind: 'offer', snapshot: { name: 'Arroz', price: '24,90' } },
      { id: 'o2', kind: 'offer', snapshot: { name: 'Feijão Carioca', price: '7,49' } },
    ],
    region: { x: 0, y: 0, w: 0.47, h: 0.34 },
    coverage: {
      regions: [
        region('p1', { x: 0.1, y: 0.5, w: 0.3, h: 0.1 }, 'o1', { source: 'art_pixels' }),
        region('t1', { x: 0.55, y: 0.5, w: 0.35, h: 0.1 }, 'o2', textLayer),
        region('i1', { x: 0.1, y: 0.7, w: 0.3, h: 0.15 }, 'o1', { source: 'image' }),
      ],
    },
    finish: {
      vignette: mode !== 'upload',
      backgroundPreset: mode === 'chroma' ? 'chroma_default' : 'none',
      channel: null,
    },
  } as unknown as SpotDocument;
}

/**
 * Props que o `buildSpotCanvasProps` monta hoje para cada modo, sem o clipe (`clip: null`, o quadro
 * de teste do `SpotCanvas`): um destaque de 1,9 a 3,6 s nas regiões `p1` e `t1`, de 57 a 108 quadros.
 */
export function spotCanvasPixelProps(
  mode: PixelMode,
  urls: { art: string; audio: string; layerImage: string },
): SpotCanvasProps {
  const props = buildSpotCanvasProps({
    document: documentOf(mode),
    compiled: {
      totalMs: 10000,
      highlights: [{ coverageRegionIds: ['p1', 't1'], fromMs: 1900, toMs: 3600 }],
    },
    urls: { art: urls.art, clip: '', audio: urls.audio, layerImages: { i1: urls.layerImage } },
  });
  return { ...props, clip: null };
}
