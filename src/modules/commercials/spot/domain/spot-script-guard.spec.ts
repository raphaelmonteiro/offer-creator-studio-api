import { findPriceInText, findPriceValueInText } from './spot-script-guard';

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

describe('findPriceValueInText (só o valor com número, D-22)', () => {
  it.each([
    ['Tudo por R$ 9,99 hoje', 'R$ 9,99'],
    ['Leve 3 por 9,99', '9,99'],
    ['bancada com 10 reais na placa', '10 reais'],
    ['por 1 real', '1 real'],
    ['só 90 centavos', '90 centavos'],
    ['5 pila', '5 pila'],
    ['3 conto', '3 conto'],
  ])('acha o valor em "%s"', (text, match) => {
    expect(findPriceValueInText(text)).toBe(match);
  });

  it.each([
    'Mesa de madeira real, luz de fim de tarde',
    'estilo real',
    'muitos reais de diferença',
    'por apenas noventa centavos',
    'Venha conhecer as ofertas da semana!',
  ])('a palavra solta de "%s" não é valor', (text) => {
    expect(findPriceValueInText(text)).toBeNull();
  });

  it('a palavra solta continua recusada pela função da abertura e do fechamento', () => {
    expect(findPriceInText('Mesa de madeira real')).toBe('real');
    expect(findPriceInText('bancada com 10 reais na placa')).toBe('reais');
  });
});
