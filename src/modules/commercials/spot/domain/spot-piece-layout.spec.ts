import type { SpotBox, SpotCoverageRegion } from './spot-document';
import { layoutSpotPiece, SPOT_PIECE_FORMATS, SpotPieceLayout } from './spot-piece-layout';
import { validateRegion } from './spot-region';

const combos = SPOT_PIECE_FORMATS.flatMap((format) =>
  [1, 2, 3, 4, 5, 6].flatMap((itemCount) =>
    [false, true].map((hasLogo) => ({ format, itemCount, hasLogo })),
  ),
);

const layoutOf = (c: (typeof combos)[number]) => layoutSpotPiece({ ...c, layoutVersion: 1 });

function covered(layout: SpotPieceLayout): SpotCoverageRegion[] {
  const regions: SpotCoverageRegion[] = [];
  layout.cells.forEach((cell, i) => {
    (['photo', 'name', 'price'] as const).forEach((kind) =>
      regions.push({
        id: `${kind}-${i}`,
        kind,
        box: cell[kind],
        offerBeatId: `b${i}`,
        layer: { source: 'art_pixels' },
      }),
    );
  });
  if (layout.logo) {
    regions.push({
      id: 'logo',
      kind: 'logo',
      box: layout.logo,
      offerBeatId: null,
      layer: { source: 'art_pixels' },
    });
  }
  return regions;
}

const px = (box: SpotBox, l: SpotPieceLayout) => ({
  w: box.w * l.widthPx,
  h: box.h * l.heightPx,
});
const disjoint = (a: SpotBox, b: SpotBox) =>
  a.x + a.w <= b.x + 2e-6 ||
  b.x + b.w <= a.x + 2e-6 ||
  a.y + a.h <= b.y + 2e-6 ||
  b.y + b.h <= a.y + 2e-6;

describe('layoutSpotPiece (D60)', () => {
  it.each(combos)('%j: janela válida e disjunta de tudo que é coberto (folga de 4 px)', (c) => {
    const l = layoutOf(c);
    expect(l.cells).toHaveLength(c.itemCount);
    expect(validateRegion(l.window, covered(l), l)).toEqual([]);
    expect(l.logo === null).toBe(!c.hasLogo);
  });

  it.each(combos)(
    '%j: janela com lados 0,18–0,65 e >= 256 px; células legíveis e dentro das margens',
    (c) => {
      const l = layoutOf(c);
      const win = px(l.window, l);
      expect(Math.min(l.window.w, l.window.h)).toBeGreaterThanOrEqual(0.18);
      expect(Math.max(l.window.w, l.window.h)).toBeLessThanOrEqual(0.65);
      expect(Math.min(win.w, win.h)).toBeGreaterThanOrEqual(256);
      for (const cell of l.cells) {
        const width = px(cell.photo, l).w / 0.96; // largura da célula = foto + respiro
        const height = px(cell.photo, l).h + px(cell.name, l).h + px(cell.price, l).h;
        expect(width).toBeGreaterThanOrEqual(280);
        expect(height).toBeGreaterThanOrEqual(240);
        for (const box of [cell.photo, cell.name, cell.price]) {
          expect(box.x * l.widthPx).toBeGreaterThanOrEqual(43 - 1e-6);
          expect((box.x + box.w) * l.widthPx).toBeLessThanOrEqual(l.widthPx - 43 + 1e-6);
        }
      }
    },
  );

  it.each(combos)('%j: nenhuma caixa coberta se sobrepõe a outra', (c) => {
    const regions = covered(layoutOf(c));
    regions.forEach((a, i) =>
      regions.slice(i + 1).forEach((b) => expect(disjoint(a.box, b.box)).toBe(true)),
    );
  });

  it('é determinístico: mesma entrada, mesma saída', () => {
    const c = { format: '9:16' as const, itemCount: 5, hasLogo: true, layoutVersion: 1 };
    expect(layoutSpotPiece(c)).toEqual(layoutSpotPiece(c));
  });

  it('tamanhos dos formatos e janela no canto inferior direito', () => {
    const a = layoutOf({ format: '4:5', itemCount: 1, hasLogo: false });
    expect([a.widthPx, a.heightPx]).toEqual([1080, 1350]);
    expect(a.window.x + a.window.w).toBeCloseTo(1 - 43 / 1080, 5);
    expect(a.window.y + a.window.h).toBeCloseTo(1 - 43 / 1350, 5);
    const b = layoutOf({ format: '9:16', itemCount: 1, hasLogo: false });
    expect([b.widthPx, b.heightPx]).toEqual([1080, 1920]);
  });

  it('última linha centralizada (5 itens em 4:5: 3 + 2)', () => {
    const l = layoutOf({ format: '4:5', itemCount: 5, hasLogo: false });
    const mid = (b: SpotBox) => b.x + b.w / 2;
    expect((mid(l.cells[3].photo) + mid(l.cells[4].photo)) / 2).toBeCloseTo(
      mid(l.cells[1].photo),
      4,
    );
  });

  it('recusa itens fora de 1..6, formato e versão desconhecidos', () => {
    const base = { format: '4:5' as const, hasLogo: false, layoutVersion: 1 };
    expect(() => layoutSpotPiece({ ...base, itemCount: 0 })).toThrow();
    expect(() => layoutSpotPiece({ ...base, itemCount: 7 })).toThrow();
    expect(() => layoutSpotPiece({ ...base, itemCount: 2, layoutVersion: 2 })).toThrow();
    expect(() => layoutSpotPiece({ ...base, itemCount: 2, format: '1:1' as never })).toThrow();
  });
});
