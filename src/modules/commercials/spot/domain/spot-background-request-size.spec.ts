import { CUSTOM_SIZE_LIMITS } from '../../../../shared/image/openai-image-capabilities';
import { SPOT_PIECE_FORMATS } from './spot-piece-layout';
import {
  BACKGROUND_THUMB_WIDTH_PX,
  backgroundFinalSize,
  backgroundRequestSize,
} from './spot-background-request-size';

const parse = (size: string): { width: number; height: number } => {
  const [width, height] = size.split('x').map(Number);
  return { width, height };
};

describe('backgroundRequestSize e backgroundFinalSize', () => {
  it('Peça 9:16 e peça 4:5: o tamanho pedido ao provedor', () => {
    expect(backgroundRequestSize('9:16')).toBe('1088x1936');
    expect(backgroundRequestSize('4:5')).toBe('1088x1360');
  });

  it('o tamanho da imagem gravada é o da peça', () => {
    expect(backgroundFinalSize('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(backgroundFinalSize('4:5')).toEqual({ width: 1080, height: 1350 });
  });

  it('a miniatura tem 240 px de largura', () => {
    expect(BACKGROUND_THUMB_WIDTH_PX).toBe(240);
  });

  describe.each(SPOT_PIECE_FORMATS)('formato %s contra CUSTOM_SIZE_LIMITS', (format) => {
    const { width, height } = parse(backgroundRequestSize(format));
    const final = backgroundFinalSize(format);

    it('lados múltiplos de 16 e até a borda máxima', () => {
      expect(width % CUSTOM_SIZE_LIMITS.multiple).toBe(0);
      expect(height % CUSTOM_SIZE_LIMITS.multiple).toBe(0);
      expect(Math.max(width, height)).toBeLessThanOrEqual(CUSTOM_SIZE_LIMITS.maxEdge);
    });

    it('área dentro do mínimo e do máximo de pixels', () => {
      expect(width * height).toBeGreaterThanOrEqual(CUSTOM_SIZE_LIMITS.minPixels);
      expect(width * height).toBeLessThanOrEqual(CUSTOM_SIZE_LIMITS.maxPixels);
    });

    it('proporção entre 1:3 e 3:1', () => {
      const ratio = width / height;
      expect(ratio).toBeGreaterThanOrEqual(1 / CUSTOM_SIZE_LIMITS.maxRatio);
      expect(ratio).toBeLessThanOrEqual(CUSTOM_SIZE_LIMITS.maxRatio);
    });

    it('proporção a até 1% da peça, para o corte ao centro perder pouco', () => {
      const diff =
        Math.abs(width / height - final.width / final.height) / (final.width / final.height);
      expect(diff).toBeLessThan(0.01);
      expect(width).toBeGreaterThanOrEqual(final.width);
      expect(height).toBeGreaterThanOrEqual(final.height);
    });
  });
});
