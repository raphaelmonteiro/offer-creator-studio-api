import { findPriceInText } from './spot-script-guard';

describe('findPriceInText (preço só pelo catálogo)', () => {
  it.each([
    ['Tudo por R$ 9,99 hoje', 'R$ 9,99'],
    ['Leve 3 por 9,99', '9,99'],
    ['só 5 reais', 'reais'],
    ['por apenas noventa centavos', 'centavos'],
    ['custa um real', 'real'],
  ])('recusa "%s"', (text, match) => {
    expect(findPriceInText(text)).toBe(match);
  });

  it.each(['Venha conhecer as ofertas da semana!', 'Aproveite, só até domingo'])(
    'aceita "%s"',
    (text) => {
      expect(findPriceInText(text)).toBeNull();
    },
  );
});
