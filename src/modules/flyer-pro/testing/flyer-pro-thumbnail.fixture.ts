import * as sharp from 'sharp';

/** Imagens sintéticas para os testes da miniatura (só testes). */

export type ThumbnailFormat = 'jpeg' | 'png' | 'webp';

export const MIME_OF: Record<ThumbnailFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** Uma imagem lisa vermelha, `alpha` 0 a 1, no formato dado. */
export function imageOf(
  format: ThumbnailFormat,
  width: number,
  height: number,
  alpha = 1,
): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r: 255, g: 0, b: 0, alpha } },
  })
    .toFormat(format)
    .toBuffer();
}

/** O arquivo como o multer o entrega ao serviço. */
export const uploaded = (buffer: Buffer, mimetype: string) => ({ buffer, mimetype });
