import * as sharp from 'sharp';
import { MockSceneImageProvider } from '../../../template-scenes/providers/mock-scene-image.provider';
import { ConfigService } from '@nestjs/config';
import { backgroundRequestSize } from '../domain/spot-background-request-size';
import { SPOT_PIECE_FORMATS } from '../domain/spot-piece-layout';
import { fitBackgroundImage, makeBackgroundThumb } from './spot-background-image-fit';

/** A imagem do provedor mock no tamanho pedido, como o processor a recebe. */
async function mockImage(format: (typeof SPOT_PIECE_FORMATS)[number]): Promise<Buffer> {
  const provider = new MockSceneImageProvider(
    new ConfigService({ TEMPLATE_SCENE_MOCK_LATENCY_MS: '0' }),
  );
  const { buffer } = await provider.generate({
    model: 'mock',
    prompt: 'Raios de sol verdes',
    size: backgroundRequestSize(format),
    quality: 'high',
    correlationId: 'test',
  });
  return buffer;
}

describe.each(SPOT_PIECE_FORMATS)('ajuste do fundo no formato %s', (format) => {
  const finals = { '9:16': [1080, 1920], '4:5': [1080, 1350] } as const;

  it('o mock devolve o tamanho pedido e o ajuste o leva às medidas finais da peça, em PNG', async () => {
    const original = await mockImage(format);
    const [pw, ph] = backgroundRequestSize(format).split('x').map(Number);
    const originalMeta = await sharp(original).metadata();
    expect([originalMeta.width, originalMeta.height]).toEqual([pw, ph]);

    const fitted = await fitBackgroundImage(original, format);
    const meta = await sharp(fitted.buffer).metadata();

    expect([fitted.width, fitted.height]).toEqual(finals[format]);
    expect([meta.width, meta.height, meta.format]).toEqual([...finals[format], 'png']);
  });

  it('a miniatura tem 240 px de largura, a proporção do fundo e é JPEG', async () => {
    const fitted = await fitBackgroundImage(await mockImage(format), format);

    const thumb = await makeBackgroundThumb(fitted.buffer);
    const meta = await sharp(thumb).metadata();

    const [fw, fh] = finals[format];
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(240);
    expect(meta.height).toBe(Math.round((240 * fh) / fw));
  });
});

describe('fitBackgroundImage: corta ao centro para cobrir', () => {
  it('uma imagem mais larga que a peça perde as laterais e mantém o centro', async () => {
    const wide = await sharp({
      create: { width: 2000, height: 1350, channels: 3, background: '#ff0000' },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 400, height: 1350, channels: 3, background: '#0000ff' },
          })
            .png()
            .toBuffer(),
          left: 800,
          top: 0,
        },
      ])
      .png()
      .toBuffer();

    const fitted = await fitBackgroundImage(wide, '4:5');
    const { data, info } = await sharp(fitted.buffer).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number): number[] => {
      const at = (y * info.width + x) * info.channels;
      return [data[at], data[at + 1], data[at + 2]];
    };

    expect(pixel(540, 675)).toEqual([0, 0, 255]);
    expect(pixel(2, 675)).toEqual([255, 0, 0]);
  });
});
