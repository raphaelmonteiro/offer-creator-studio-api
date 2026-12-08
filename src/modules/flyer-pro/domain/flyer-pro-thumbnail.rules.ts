/** A miniatura da primeira página do encarte: o que o servidor aceita, como a reencoda e onde a guarda. */

/** O arquivo enviado: até 2 MB (o servidor reencoda para bem menos). */
export const THUMBNAIL_MAX_BYTES = 2_097_152;
/** A largura máxima da miniatura guardada; imagem mais estreita não é aumentada. */
export const THUMBNAIL_MAX_WIDTH = 640;
export const THUMBNAIL_JPEG_QUALITY = 80;

export const THUMBNAIL_MIME_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
/** Os formatos que o `sharp` lê do conteúdo (o cabeçalho `Content-Type` sozinho não basta). */
export const THUMBNAIL_FORMATS: readonly string[] = ['jpeg', 'png', 'webp'];

/** Sob `UPLOAD_DEST`; nenhum GC varre esta pasta (a coluna `thumbnailUrl` é a única referência). */
const THUMBNAILS_DIR = 'flyer-pro/thumbnails';

/** O caminho do arquivo dentro de `UPLOAD_DEST`: um por encarte, sempre o mesmo (a nova miniatura sobrescreve). */
export const thumbnailRelativePath = (documentId: string): string =>
  `${THUMBNAILS_DIR}/${documentId}.jpg`;

/** A URL relativa guardada na coluna: o `v` muda a cada envio e tira a imagem velha do cache do navegador. */
export const thumbnailUrlOf = (documentId: string, version: number): string =>
  `/uploads/${thumbnailRelativePath(documentId)}?v=${version}`;
