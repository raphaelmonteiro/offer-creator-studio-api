import * as sharp from 'sharp';
import type { RawImage } from '../../services/mc-body-tile-image';
import { composeArtInvalid } from '../domain/spot-compose-art-invalid';
import { SPOT_PIECE_SIZE, SpotPieceFormat } from '../domain/spot-piece-layout';

/** Limite de cada arquivo da arte, conferido aqui (o interceptor das rotas aceita até 50 MB, `fileUploadOptions`, PV-7). */
export const SPOT_COMPOSED_ART_MAX_BYTES = 15 * 1024 * 1024;

async function metadataOf(file: Buffer): Promise<sharp.Metadata | null> {
  try {
    return await sharp(file).metadata();
  } catch {
    return null;
  }
}

/**
 * Confere a forma de um arquivo da arte (400 `SPOT_COMPOSE_ART_INVALID`: tamanho, depois PNG, depois as dimensões
 * exatas do formato) e devolve os pixels em RGBA. As mensagens são as do requisito "Conferência da arte no backend".
 */
export async function readComposedPng(file: Buffer, format: SpotPieceFormat): Promise<RawImage> {
  if (file.length > SPOT_COMPOSED_ART_MAX_BYTES) composeArtInvalid('A arte passou de 15 MB.');
  const meta = await metadataOf(file);
  if (meta?.format !== 'png') composeArtInvalid('A arte precisa ser uma imagem PNG.');
  const { widthPx, heightPx } = SPOT_PIECE_SIZE[format];
  if (meta.width !== widthPx || meta.height !== heightPx) {
    composeArtInvalid(
      `A arte precisa ter ${widthPx} × ${heightPx} px, como o formato ${format}. Chegou com ${meta.width} × ${meta.height} px.`,
    );
  }
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
