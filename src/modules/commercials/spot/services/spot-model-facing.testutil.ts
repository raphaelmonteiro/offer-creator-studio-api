import * as sharp from 'sharp';
import { SpotDocument } from '../domain/spot-document';

export const FACING_W = 400;
export const FACING_H = 500;
export const FACING_BG = { r: 40, g: 90, b: 200 };

/** Arte azul lisa com um "bloco de texto" branco (preço) e um "personagem" vermelho no canto. */
export async function makeFacingArt(): Promise<Buffer> {
  const price = await sharp({
    create: { width: 120, height: 40, channels: 3, background: '#ffffff' },
  })
    .png()
    .toBuffer();
  const hero = await sharp({
    create: { width: 100, height: 100, channels: 3, background: '#cc0000' },
  })
    .png()
    .toBuffer();
  return sharp({
    create: { width: FACING_W, height: FACING_H, channels: 3, background: FACING_BG },
  })
    .composite([
      { input: price, left: 200, top: 300 },
      { input: hero, left: 10, top: 10 },
    ])
    .png()
    .toBuffer();
}

/** O documento do spot de teste: `over_art`, `art_as_is`, região no canto de cima e um bloco de preço coberto. */
export const facingDocument = (over: Partial<SpotDocument> = {}): SpotDocument =>
  ({
    art: { widthPx: FACING_W, heightPx: FACING_H },
    mode: 'over_art',
    contextSource: 'art_as_is',
    region: { x: 0, y: 0, w: 0.5, h: 0.4 },
    coverage: {
      status: 'confirmed',
      source: 'operator',
      regions: [
        {
          id: 'p',
          kind: 'price',
          box: { x: 0.5, y: 0.6, w: 0.3, h: 0.08 },
          offerBeatId: null,
          layer: { source: 'art_pixels' },
        },
      ],
    },
    ...over,
  }) as unknown as SpotDocument;

/** Figura recortada de teste (PNG com alfa, 80 × 160): cabeça de 40 × 40 e corpo de 60 × 120, o resto transparente. */
export async function makeFacingFigure(
  colors: { head: string; body: string } = { head: '#d9a066', body: '#a02020' },
): Promise<Buffer> {
  const block = (width: number, height: number, background: string) =>
    sharp({ create: { width, height, channels: 3, background } })
      .png()
      .toBuffer();
  return sharp({
    create: { width: 80, height: 160, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: await block(40, 40, colors.head), left: 20, top: 0 },
      { input: await block(60, 120, colors.body), left: 10, top: 40 },
    ])
    .png()
    .toBuffer();
}

/** O pixel `(x, y)` de um PNG como `[r, g, b]`. */
export async function facingPixel(png: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [data[at], data[at + 1], data[at + 2]];
}
