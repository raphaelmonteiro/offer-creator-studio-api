import * as sharp from 'sharp';

/**
 * O recorte de teste do personagem (PNG com alfa) para a imagem do motor: a figura inteira de `whole` px, de cor sem risco
 * para a cor-chave, e a parte de cima (`bust`) com a largura própria e centrada, o resto da largura toda. Com `cutRatio`
 * (a linha do corte) o busto e o meio corpo cortam exatamente `bust.height` linhas e a largura `bust.width`; no inteiro o
 * recorte é `whole` e `bust` não conta.
 */
export async function engineCutoutOf(args: {
  whole: { width: number; height: number };
  bust?: { width: number; height: number };
}): Promise<{ cutout: Buffer; cutRatio: number }> {
  const { whole } = args;
  const bust = args.bust ?? whole;
  const data = Buffer.alloc(whole.width * whole.height * 4);
  const left = Math.floor((whole.width - bust.width) / 2);
  for (let y = 0; y < whole.height; y += 1) {
    const [from, to] = y < bust.height ? [left, left + bust.width] : [0, whole.width];
    for (let x = from; x < to; x += 1) data.set([160, 32, 32, 255], (y * whole.width + x) * 4);
  }
  const cutout = await sharp(data, {
    raw: { width: whole.width, height: whole.height, channels: 4 },
  })
    .png()
    .toBuffer();
  return { cutout, cutRatio: bust.height / whole.height };
}
