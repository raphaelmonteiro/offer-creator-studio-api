import * as sharp from 'sharp';

/** Quadro dos PNGs de teste do `SpotCanvas` (par nos dois lados, como as props exigem). */
export const TEST_ART_SIZE = { width: 360, height: 450 } as const;

type ArtVariant = 'art' | 'flat' | 'layer';

const channels = (variant: ArtVariant, x: number, y: number): [number, number, number] => {
  const { width, height } = TEST_ART_SIZE;
  if (variant === 'flat') {
    const checker = ((x >> 4) + (y >> 4)) & 1;
    return [
      255 - Math.floor((x * 255) / width),
      255 - Math.floor((y * 255) / height),
      checker ? 220 : 30,
    ];
  }
  if (variant === 'layer') return [40 + (x % 64), 120, 200 - (y % 64)];
  return [
    Math.floor((x * 255) / width),
    Math.floor((y * 255) / height),
    ((x >> 5) + (y >> 5)) & 1 ? 200 : 60,
  ];
};

/**
 * PNG determinístico (gradiente com xadrez) das mídias do render de teste: `art` é a arte, `flat`
 * outra imagem do mesmo tamanho (a arte achatada do `highlightSrc`), `layer` a imagem de uma camada.
 */
export async function testArtPng(variant: ArtVariant): Promise<Buffer> {
  const { width, height } = TEST_ART_SIZE;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      raw.set(channels(variant, x, y), (y * width + x) * 3);
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}
