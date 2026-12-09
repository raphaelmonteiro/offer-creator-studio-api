import * as sharp from 'sharp';
import {
  backgroundFinalSize,
  BACKGROUND_THUMB_WIDTH_PX,
} from '../domain/spot-background-request-size';
import { SpotPieceFormat } from '../domain/spot-piece-layout';

/**
 * Ajusta a imagem do provedor ao tamanho da peça (1080 × 1350 em 4:5, 1080 × 1920 em 9:16), cortada ao centro para
 * cobrir (D-14), em PNG. Devolve o arquivo e as medidas finais.
 */
export async function fitBackgroundImage(
  input: Buffer,
  format: SpotPieceFormat,
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const { width, height } = backgroundFinalSize(format);
  const buffer = await sharp(input)
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();
  return { buffer, width, height };
}

/** A miniatura de 240 px de largura em JPEG, da imagem já ajustada. */
export function makeBackgroundThumb(fitted: Buffer): Promise<Buffer> {
  return sharp(fitted)
    .resize({ width: BACKGROUND_THUMB_WIDTH_PX })
    .jpeg({ quality: 80 })
    .toBuffer();
}

/**
 * O fundo gravado no tamanho que o provedor aceita, para ser editado. Estica em vez de cortar (a diferença é menor que 1%),
 * para os ajustes seguidos não irem comendo as bordas.
 */
export function toBackgroundRequestSize(input: Buffer, size: string): Promise<Buffer> {
  const [width, height] = size.split('x').map(Number);
  return sharp(input).resize(width, height, { fit: 'fill' }).png().toBuffer();
}
