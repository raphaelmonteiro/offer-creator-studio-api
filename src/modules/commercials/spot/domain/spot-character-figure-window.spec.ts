import { analyzeFigure } from './spot-character-figure';
import { figureWindowOf } from './spot-character-figure-window';
import { figureWithNeck } from './spot-character-mask.testutil';

const farmer = analyzeFigure(figureWithNeck({ neckFrom: 201, neckRows: 40 }));

describe('figureWindowOf', () => {
  it('meio corpo e busto: a união das faixas até a linha e a fração da altura que a linha mostra', () => {
    expect(figureWindowOf(farmer.bands, 'bust', 0.1)).toEqual({
      left: 0.2,
      right: 0.8,
      shown: 0.1,
    });
    expect(figureWindowOf(farmer.bands, 'half_body', 0.7)).toEqual({
      left: 0.0333,
      right: 0.9667,
      shown: 0.7,
    });
  });

  it('inteiro e cortado na borda: a figura toda, mesmo com um corte no campo', () => {
    const whole = { left: 0, right: 1, shown: 1 };
    expect(figureWindowOf(farmer.bands, 'full', null)).toEqual(whole);
    expect(figureWindowOf(farmer.bands, 'edge_cut', 0.44)).toEqual(whole);
  });

  it('faixas sem pixel até a linha, ou busto sem linha: a figura toda como reserva, e a altura é a da linha', () => {
    expect(figureWindowOf([null, null], 'bust', 0.5)).toEqual({ left: 0, right: 1, shown: 0.5 });
    expect(figureWindowOf(farmer.bands, 'bust', null)).toEqual({ left: 0, right: 1, shown: 1 });
  });
});
