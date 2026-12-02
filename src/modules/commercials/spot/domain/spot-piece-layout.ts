import type { SpotBox } from './spot-document';

/** Versão do layout gravada no descritor: mudar a geometria sobe a versão; a antiga continua disponível. */
export const SPOT_PIECE_LAYOUT_VERSION = 1;
/** Máximo de itens que a grade da peça comporta. */
export const SPOT_PIECE_MAX_ITEMS = 6;
export const SPOT_PIECE_FORMATS = ['4:5', '9:16'] as const;
export type SpotPieceFormat = (typeof SPOT_PIECE_FORMATS)[number];

/** Base de 1080 px de largura; a altura vem do formato. */
export const SPOT_PIECE_SIZE: Record<SpotPieceFormat, { widthPx: number; heightPx: number }> = {
  '4:5': { widthPx: 1080, heightPx: 1350 },
  '9:16': { widthPx: 1080, heightPx: 1920 },
};

const MARGIN_PX = 43;
const GAP_PX = 27;
const LOGO = { heightFraction: 0.09, widthFraction: 0.5 } as const;
/** Janela do personagem (fração da arte), canto inferior direito. */
const WINDOW_SIZE: Record<SpotPieceFormat, { w: number; h: number }> = {
  '4:5': { w: 0.46, h: 0.36 },
  '9:16': { w: 0.5, h: 0.28 },
};
/** Colunas por quantidade de itens (índice = itens). */
const COLUMNS: Record<SpotPieceFormat, readonly number[]> = {
  '4:5': [0, 1, 2, 3, 2, 3, 3],
  '9:16': [0, 1, 1, 1, 2, 2, 2],
};
/** Fatias da célula: foto, nome e preço (somam 1). */
const SLICES = { photo: 0.58, name: 0.2 } as const;
const CELL_PADDING = 0.02;

export interface SpotPieceCell {
  photo: SpotBox;
  name: SpotBox;
  price: SpotBox;
}

export interface SpotPieceLayout {
  widthPx: number;
  heightPx: number;
  window: SpotBox;
  logo: SpotBox | null;
  cells: SpotPieceCell[];
}

export interface SpotPieceLayoutInput {
  format: SpotPieceFormat;
  itemCount: number;
  hasLogo: boolean;
  layoutVersion: number;
}

interface PxBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

function toFraction(box: PxBox, size: { widthPx: number; heightPx: number }): SpotBox {
  return {
    x: round(box.x / size.widthPx),
    y: round(box.y / size.heightPx),
    w: round(box.w / size.widthPx),
    h: round(box.h / size.heightPx),
  };
}

function cellBoxes(cell: PxBox): Record<keyof SpotPieceCell, PxBox> {
  const pad = cell.w * CELL_PADDING;
  const x = cell.x + pad;
  const w = cell.w - 2 * pad;
  const photoH = cell.h * SLICES.photo;
  const nameH = cell.h * SLICES.name;
  return {
    photo: { x, y: cell.y, w, h: photoH },
    name: { x, y: cell.y + photoH, w, h: nameH },
    price: { x, y: cell.y + photoH + nameH, w, h: cell.h - photoH - nameH },
  };
}

/** Distribui `count` células em `cols` colunas, linha a linha, com a última linha centralizada. */
function gridCells(count: number, cols: number, zone: PxBox): PxBox[] {
  const rows = Math.ceil(count / cols);
  const cellW = (zone.w - GAP_PX * (cols - 1)) / cols;
  const cellH = (zone.h - GAP_PX * (rows - 1)) / rows;
  const cells: PxBox[] = [];
  for (let index = 0; index < count; index += 1) {
    const row = Math.floor(index / cols);
    const inRow = Math.min(cols, count - row * cols);
    const offset = ((cols - inRow) / 2) * (cellW + GAP_PX);
    const col = index - row * cols;
    cells.push({
      x: zone.x + offset + col * (cellW + GAP_PX),
      y: zone.y + row * (cellH + GAP_PX),
      w: cellW,
      h: cellH,
    });
  }
  return cells;
}

/** Recusa formato/versão/quantidade fora do layout (erro de programação: o service valida antes). */
function assertLayoutInput(input: SpotPieceLayoutInput): { widthPx: number; heightPx: number } {
  const size = SPOT_PIECE_SIZE[input.format];
  if (!size || input.layoutVersion !== SPOT_PIECE_LAYOUT_VERSION) {
    throw new Error(`Layout da peça não suportado: ${input.format} v${input.layoutVersion}`);
  }
  if (
    !Number.isInteger(input.itemCount) ||
    input.itemCount < 1 ||
    input.itemCount > SPOT_PIECE_MAX_ITEMS
  ) {
    throw new Error(`Quantidade de itens fora do layout: ${input.itemCount}`);
  }
  return size;
}

/**
 * Layout da peça montada (D60): função pura e determinística. Janela do personagem fixa no canto
 * inferior direito, faixa do logo no topo (quando há) e a grade acima da janela; as caixas
 * `photo`/`name`/`price` de cada oferta são as regiões cobertas. Todas em fração da arte.
 */
export function layoutSpotPiece(input: SpotPieceLayoutInput): SpotPieceLayout {
  const size = assertLayoutInput(input);
  const { widthPx, heightPx } = size;
  const win = WINDOW_SIZE[input.format];
  const windowPx: PxBox = {
    x: widthPx - MARGIN_PX - win.w * widthPx,
    y: heightPx - MARGIN_PX - win.h * heightPx,
    w: win.w * widthPx,
    h: win.h * heightPx,
  };
  const logoPx: PxBox | null = input.hasLogo
    ? {
        x: (widthPx * (1 - LOGO.widthFraction)) / 2,
        y: MARGIN_PX,
        w: widthPx * LOGO.widthFraction,
        h: heightPx * LOGO.heightFraction,
      }
    : null;
  const top = logoPx ? logoPx.y + logoPx.h + GAP_PX : MARGIN_PX;
  const zone: PxBox = {
    x: MARGIN_PX,
    y: top,
    w: widthPx - 2 * MARGIN_PX,
    h: windowPx.y - GAP_PX - top,
  };
  const cols = COLUMNS[input.format][input.itemCount];
  const cells = gridCells(input.itemCount, cols, zone).map((cell) => {
    const boxes = cellBoxes(cell);
    return {
      photo: toFraction(boxes.photo, size),
      name: toFraction(boxes.name, size),
      price: toFraction(boxes.price, size),
    };
  });
  return {
    widthPx,
    heightPx,
    window: toFraction(windowPx, size),
    logo: logoPx ? toFraction(logoPx, size) : null,
    cells,
  };
}
