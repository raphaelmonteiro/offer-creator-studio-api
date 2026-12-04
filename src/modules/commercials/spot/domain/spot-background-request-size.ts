import { SPOT_PIECE_SIZE, SpotPieceFormat } from './spot-piece-layout';

/** Tamanho pedido ao provedor, `LARGURAxALTURA`, múltiplo de 16 e dentro da tabela de capacidades (D-14). */
const REQUEST_SIZE: Record<SpotPieceFormat, { width: number; height: number }> = {
  '4:5': { width: 1088, height: 1360 },
  '9:16': { width: 1088, height: 1936 },
};

/** O `size` do pedido de imagem do fundo: `1088x1360` em 4:5 e `1088x1936` em 9:16. */
export function backgroundRequestSize(format: SpotPieceFormat): string {
  const { width, height } = REQUEST_SIZE[format];
  return `${width}x${height}`;
}

/** O tamanho da imagem gravada: o da peça (1080 × 1350 em 4:5 e 1080 × 1920 em 9:16), o do palco e o da arte. */
export function backgroundFinalSize(format: SpotPieceFormat): { width: number; height: number } {
  const { widthPx, heightPx } = SPOT_PIECE_SIZE[format];
  return { width: widthPx, height: heightPx };
}

/** Largura da miniatura em JPEG (D-14); a altura segue a proporção do fundo. */
export const BACKGROUND_THUMB_WIDTH_PX = 240;
