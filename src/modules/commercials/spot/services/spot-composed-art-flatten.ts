import * as sharp from 'sharp';

/**
 * A arte achatada (D-13): o plano da frente por cima do de trás, PNG no tamanho dos dois. É a arte que o destaque e o
 * contexto do motor leem. Sem plano da frente não há o que achatar e vale o plano de trás como veio.
 */
export async function flattenComposedArt(back: Buffer, front: Buffer | null): Promise<Buffer> {
  if (!front) return back;
  return sharp(back)
    .composite([{ input: front }])
    .png()
    .toBuffer();
}
