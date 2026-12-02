import type { SpotBox } from '../domain/spot-document';
import {
  escapeXml,
  fitName,
  inkFor,
  priceLabel,
  SPOT_PIECE_FONT,
  textWidthEm,
} from '../domain/spot-piece-text';
import type { SpotPieceRenderItem } from './spot-piece-renderer';

export interface PxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const toPx = (box: SpotBox, size: { widthPx: number; heightPx: number }): PxRect => ({
  left: Math.round(box.x * size.widthPx),
  top: Math.round(box.y * size.heightPx),
  width: Math.max(1, Math.round(box.w * size.widthPx)),
  height: Math.max(1, Math.round(box.h * size.heightPx)),
});

const FONT_ATTRS = `font-family="${SPOT_PIECE_FONT}, sans-serif" font-weight="700"`;

function nameSvg(item: SpotPieceRenderItem, rect: PxRect, ink: string): string {
  const fitted = fitName(item.name, rect.width, rect.height);
  const lineH = fitted.fontPx * 1.15;
  const block = lineH * fitted.lines.length;
  const first = rect.top + (rect.height - block) / 2 + fitted.fontPx * 0.88;
  const cx = rect.left + rect.width / 2;
  return fitted.lines
    .map(
      (line, i) =>
        `<text x="${cx}" y="${(first + i * lineH).toFixed(1)}" text-anchor="middle" ` +
        `font-size="${fitted.fontPx}" fill="${ink}" ${FONT_ATTRS}>${escapeXml(line)}</text>`,
    )
    .join('');
}

function priceSvg(item: SpotPieceRenderItem, rect: PxRect, colors: { ink: string; paper: string }) {
  const label = priceLabel(item.price, item.unit, rect.width, rect.height);
  const textW =
    textWidthEm(label.main) * label.mainPx +
    (label.unit ? 0.25 * label.mainPx + textWidthEm(label.unit) * label.unitPx : 0);
  const padX = label.mainPx * 0.4;
  const boxW = Math.min(rect.width, textW + 2 * padX);
  const boxH = Math.min(rect.height, label.mainPx * 1.3);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const unit = label.unit
    ? `<tspan font-size="${label.unitPx}" dx="${(label.mainPx * 0.25).toFixed(1)}">${escapeXml(label.unit)}</tspan>`
    : '';
  return (
    `<rect x="${(cx - boxW / 2).toFixed(1)}" y="${(cy - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" ` +
    `height="${boxH.toFixed(1)}" rx="${(boxH * 0.22).toFixed(1)}" fill="${colors.ink}"/>` +
    `<text x="${cx}" y="${(cy + label.mainPx * 0.35).toFixed(1)}" text-anchor="middle" ` +
    `font-size="${label.mainPx}" fill="${colors.paper}" ${FONT_ATTRS}>${escapeXml(label.main)}${unit}</text>`
  );
}

/** SVG do tamanho da peça só com nome e preço de cada item (fundo transparente). */
export function buildTextOverlaySvg(args: {
  size: { widthPx: number; heightPx: number };
  color: string;
  items: SpotPieceRenderItem[];
  cells: Array<{ name: SpotBox; price: SpotBox }>;
}): Buffer {
  const colors = inkFor(args.color);
  const body = args.items
    .map((item, i) => {
      const cell = args.cells[i];
      return (
        nameSvg(item, toPx(cell.name, args.size), colors.ink) +
        priceSvg(item, toPx(cell.price, args.size), colors)
      );
    })
    .join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${args.size.widthPx}" height="${args.size.heightPx}">${body}</svg>`,
  );
}
