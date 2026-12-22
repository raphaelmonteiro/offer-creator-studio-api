import * as sharp from 'sharp';

/** Fotos de produto geradas pelo sharp para os testes da medida (só testes). */

interface Rectangle {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ProductPhotoOptions {
  width?: number;
  height?: number;
  /** Cor do fundo, ou `transparent`; ausente é branco. */
  ground?: string;
  /** O retângulo escuro que faz o papel do produto; ausente, a foto é só o fundo. */
  product?: Rectangle;
}

/** Um PNG de `width` × `height` (padrão 1000 × 1000) com o fundo pedido e, se houver, o produto. */
export async function productPhoto(options: ProductPhotoOptions): Promise<Buffer> {
  const { width = 1000, height = 1000, ground = '#ffffff', product } = options;
  const background = ground === 'transparent' ? { r: 0, g: 0, b: 0, alpha: 0 } : ground;
  const canvas = sharp({ create: { width, height, channels: 4, background } });
  if (!product) return canvas.png().toBuffer();
  const block = await sharp({
    create: {
      width: product.width,
      height: product.height,
      channels: 4,
      background: '#1f3d7a',
    },
  })
    .png()
    .toBuffer();
  return canvas
    .composite([{ input: block, left: product.left, top: product.top }])
    .png()
    .toBuffer();
}
