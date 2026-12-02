import { SpotCoverageRegion } from './spot-document';
import { suggestRegion, validateRegion } from './spot-region';

const art = { widthPx: 1080, heightPx: 1350 };
const block = (id: string, x: number, y: number, w: number, h: number): SpotCoverageRegion => ({
  id,
  kind: 'price',
  box: { x, y, w, h },
  offerBeatId: null,
  layer: { source: 'art_pixels' },
});

describe('validateRegion', () => {
  it('região livre e dentro dos limites é válida', () => {
    expect(validateRegion({ x: 0.5, y: 0.6, w: 0.4, h: 0.3 }, [], art)).toEqual([]);
  });

  it('fora da arte, pequena e grande demais', () => {
    expect(validateRegion({ x: 0.8, y: 0, w: 0.4, h: 0.3 }, [], art)[0].code).toBe(
      'REGION_OUT_OF_BOUNDS',
    );
    expect(validateRegion({ x: 0, y: 0, w: 0.1, h: 0.3 }, [], art)[0].code).toBe(
      'REGION_TOO_SMALL',
    );
    expect(validateRegion({ x: 0, y: 0, w: 0.7, h: 0.3 }, [], art)[0].code).toBe(
      'REGION_TOO_LARGE',
    );
  });

  it('sobre bloco coberto é recusada e aponta o bloco; a folga de 4 px conta', () => {
    const covered = [block('preco', 0.5, 0.5, 0.2, 0.1)];
    const over = validateRegion({ x: 0.4, y: 0.4, w: 0.3, h: 0.2 }, covered, art);
    expect(over).toEqual([
      expect.objectContaining({ code: 'REGION_OVERLAPS_COVERED', coveredId: 'preco' }),
    ]);
    // encosta no bloco (sem folga) -> ainda recusa por causa dos 4 px
    expect(validateRegion({ x: 0.2, y: 0.5, w: 0.3, h: 0.2 }, covered, art)).toHaveLength(1);
    // 8 px de distância -> livre
    expect(validateRegion({ x: 0.2 - 8 / 1080, y: 0.5, w: 0.3, h: 0.2 }, covered, art)).toEqual([]);
  });
});

describe('suggestRegion', () => {
  it('sem bloco, sugere o canto inferior direito', () => {
    expect(suggestRegion([], art)).toEqual({ x: 0.55, y: 0.66, w: 0.45, h: 0.34 });
  });

  it('pula cantos ocupados e devolve null sem canto livre', () => {
    const br = block('br', 0.6, 0.7, 0.4, 0.3);
    expect(suggestRegion([br], art)).toEqual({ x: 0, y: 0.66, w: 0.45, h: 0.34 });
    const all = [
      br,
      block('bl', 0, 0.7, 0.4, 0.3),
      block('tr', 0.6, 0, 0.4, 0.3),
      block('tl', 0, 0, 0.4, 0.3),
    ];
    expect(suggestRegion(all, art)).toBeNull();
  });
});
