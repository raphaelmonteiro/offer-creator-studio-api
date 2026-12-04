import { ceilCent, usd6 } from './spot-usd';

describe('spot-usd', () => {
  it('usd6 arredonda a 6 casas', () => {
    expect(usd6(0.0288004)).toBe(0.0288);
    expect(usd6(2.4062501)).toBe(2.40625);
  });

  it.each([
    [2.4375, 2.44],
    [2.4, 2.4],
    [2.406, 2.41],
    [2.640001, 2.65],
    [2.64, 2.64],
    [0, 0],
  ])('ceilCent(%s) = %s', (value, expected) => {
    expect(ceilCent(value)).toBe(expected);
  });

  it('o ruído de ponto flutuante abaixo de 1e-6 não sobe um centavo', () => {
    expect(ceilCent(0.1 + 0.2 + 2.1)).toBe(2.4);
  });
});
