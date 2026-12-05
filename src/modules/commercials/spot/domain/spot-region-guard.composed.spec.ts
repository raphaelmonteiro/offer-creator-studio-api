import { SpotRuleError } from './spot-errors';
import type { SpotBeat, SpotCoverageRegion } from './spot-document';
import { assertRegionFree } from './spot-region-guard';

const beats = [{ id: 'o1', kind: 'offer' }] as unknown as SpotBeat[];
const price: SpotCoverageRegion = {
  id: 'o1:price',
  kind: 'price',
  box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
  offerBeatId: 'o1',
  layer: { source: 'art_pixels' },
};
/** A janela do personagem em cima do preço: a guarda de hoje recusa. */
const OVER_PRICE = { x: 0.4, y: 0.45, w: 0.3, h: 0.3 };
const SIZE = { widthPx: 1080, heightPx: 1350 };

const guard = (kind?: 'upload' | 'composed') => () =>
  assertRegionFree({
    region: OVER_PRICE,
    coverage: [price],
    art: { ...SIZE, ...(kind ? { kind } : {}) },
    beats,
  });

describe('assertRegionFree: a guarda da janela não vale no spot composto (a silhueta da 61 a substitui)', () => {
  it('com art.kind composed a janela sobre o preço não é recusada aqui', () => {
    expect(guard('composed')).not.toThrow();
  });

  it('com a arte enviada, ou sem o tipo da arte, a mesma janela segue recusada (422 SPOT_REGION_INVALID)', () => {
    for (const call of [guard('upload'), guard()]) {
      expect(call).toThrow(SpotRuleError);
      expect(call).toThrow(expect.objectContaining({ code: 'SPOT_REGION_INVALID' }));
    }
  });
});
