import * as sharp from 'sharp';
import { flyerProThumbnailInvalid } from '../domain/flyer-pro-thumbnail.errors';
import {
  THUMBNAIL_FORMATS,
  THUMBNAIL_JPEG_QUALITY,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_MAX_WIDTH,
  THUMBNAIL_MIME_TYPES,
} from '../domain/flyer-pro-thumbnail.rules';

const TYPE_MESSAGE = 'A miniatura precisa ser JPEG, PNG ou WebP.';
const UNREADABLE_MESSAGE = 'Não foi possível ler a imagem da miniatura.';

type UploadedThumbnail = Pick<Express.Multer.File, 'buffer' | 'mimetype'> | undefined;

/** Recusa (422) o que não é imagem aceita: sem arquivo, passa de 2 MB, tipo do cabeçalho ou formato do conteúdo. */
async function assertAccepted(file: UploadedThumbnail): Promise<Buffer> {
  if (!file?.buffer?.length) throw flyerProThumbnailInvalid('Envie um arquivo de imagem.');
  if (file.buffer.length > THUMBNAIL_MAX_BYTES) {
    throw flyerProThumbnailInvalid('A miniatura passa de 2 MB.');
  }
  if (!THUMBNAIL_MIME_TYPES.includes(file.mimetype)) throw flyerProThumbnailInvalid(TYPE_MESSAGE);
  let format: string | undefined;
  try {
    format = (await sharp(file.buffer).metadata()).format;
  } catch {
    throw flyerProThumbnailInvalid(UNREADABLE_MESSAGE);
  }
  if (!THUMBNAIL_FORMATS.includes(format ?? '')) throw flyerProThumbnailInvalid(TYPE_MESSAGE);
  return file.buffer;
}

/**
 * A miniatura que o navegador mandou, reencodada em JPEG de no máximo 640 px de largura (sem aumentar a menor), qualidade
 * 80, com a transparência sobre o branco. Lança 422 `FLYER_PRO_THUMBNAIL_INVALID` e não devolve nada se o arquivo não serve.
 */
export async function encodeThumbnail(file: UploadedThumbnail): Promise<Buffer> {
  const input = await assertAccepted(file);
  try {
    return await sharp(input)
      .rotate()
      .resize({ width: THUMBNAIL_MAX_WIDTH, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: THUMBNAIL_JPEG_QUALITY })
      .toBuffer();
  } catch {
    throw flyerProThumbnailInvalid(UNREADABLE_MESSAGE);
  }
}
