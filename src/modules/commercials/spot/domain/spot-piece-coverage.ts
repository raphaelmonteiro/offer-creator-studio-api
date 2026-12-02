import type { SpotBox } from './spot-document';
import type { SpotPieceDescriptor } from './spot-piece-descriptor';
import { layoutSpotPiece, SpotPieceLayout } from './spot-piece-layout';

export interface SpotPieceCoverageBox {
  kind: 'price' | 'name' | 'photo' | 'logo';
  box: SpotBox;
  /** Posição do item na grade; `null` no logo. */
  offerIndex: number | null;
}

/** Layout da peça a partir do descritor (a mesma função serve a montagem, a cobertura e a regeração). */
export function layoutOfDescriptor(
  descriptor: Pick<SpotPieceDescriptor, 'format' | 'layoutVersion' | 'client'> & {
    items: unknown[];
  },
): SpotPieceLayout {
  return layoutSpotPiece({
    format: descriptor.format,
    layoutVersion: descriptor.layoutVersion,
    itemCount: descriptor.items.length,
    hasLogo: descriptor.client !== null,
  });
}

/** Regiões cobertas nascidas do layout: foto/nome/preço de cada item (na ordem) e o logo. */
export function pieceCoverageBoxes(layout: SpotPieceLayout): SpotPieceCoverageBox[] {
  const boxes: SpotPieceCoverageBox[] = layout.cells.flatMap((cell, offerIndex) => [
    { kind: 'photo' as const, box: cell.photo, offerIndex },
    { kind: 'name' as const, box: cell.name, offerIndex },
    { kind: 'price' as const, box: cell.price, offerIndex },
  ]);
  if (layout.logo) boxes.push({ kind: 'logo', box: layout.logo, offerIndex: null });
  return boxes;
}
