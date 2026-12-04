import { liftEffect } from './spot-canvas.lift';

describe('liftEffect (D-19)', () => {
  it('no pleno: escala 1,04 e sombra 0 8px 24px a 35 %', () => {
    expect(liftEffect(1)).toEqual({
      transform: 'scale(1.04)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
    });
  });

  it('na entrada e na saída cresce com a curva: a metade do efeito em 0,5', () => {
    expect(liftEffect(0.5)).toEqual({
      transform: 'scale(1.02)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.175)',
    });
  });

  it('em 0 a caixa é igual à arte por baixo: sem aumento e sem sombra', () => {
    expect(liftEffect(0)).toEqual({
      transform: 'scale(1)',
      boxShadow: '0 8px 24px rgba(0,0,0,0)',
    });
  });
});
