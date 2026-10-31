import { checkSpoken, containsSequence, spokenTokens, spokenWarnings } from './spot-spoken-check';

const w = (text: string, start: number, end: number) => ({
  text,
  start,
  end,
  type: 'word' as const,
});
const words = (spoken: string, from = 0) =>
  spoken.split(' ').map((t, i) => w(t, from + i * 0.3, from + i * 0.3 + 0.25));

const beat = {
  beatId: 'o1',
  kind: 'offer' as const,
  startMs: 0,
  endMs: 5000,
  name: 'Arroz Tio João',
  price: '24,90',
};

describe('tokens do falado', () => {
  it('normaliza acento, pontuação e números (24,90 e R$ 24,90 viram extenso)', () => {
    expect(spokenTokens('Arroz, João!')).toEqual(['arroz', 'joao']);
    expect(spokenTokens('R$ 24,90').join(' ')).toBe('vinte e quatro reais e noventa centavos');
    expect(spokenTokens('por 5 reais e 90 centavos').join(' ')).toBe(
      'por cinco reais e noventa centavos',
    );
  });

  it('sequência contígua e em ordem', () => {
    expect(containsSequence(['a', 'b', 'c'], ['b', 'c'])).toBe(true);
    expect(containsSequence(['a', 'b', 'c'], ['c', 'b'])).toBe(false);
  });
});

describe('checkSpoken', () => {
  it('preço e nome certos: ok', () => {
    const heard = words('Arroz Tio João por vinte e quatro reais e noventa centavos');
    expect(checkSpoken(heard, [beat]).get('o1')).toMatchObject({ priceOk: true, nameOk: true });
  });

  it('"vinte e quatro reais e nove centavos" para 24,90: preço divergente (spec)', () => {
    const heard = words('Arroz Tio João por vinte e quatro reais e nove centavos');
    const check = checkSpoken(heard, [beat]).get('o1');
    expect(check).toMatchObject({ priceOk: false, nameOk: true });
    const warns = spokenWarnings(new Map([['o1', check!]]), new Map([['o1', 'Arroz Tio João']]));
    expect(warns).toEqual([
      expect.objectContaining({
        code: 'SPOKEN_PRICE_MISMATCH',
        beatId: 'o1',
        message: expect.stringContaining('preço de Arroz Tio João'),
      }),
    ]);
  });

  it('STT escrevendo dígitos ("24 reais e 90 centavos") também confere', () => {
    const heard = words('Arroz Tio João por 24 reais e 90 centavos');
    expect(checkSpoken(heard, [beat]).get('o1')?.priceOk).toBe(true);
  });

  it('nome com menos de 80 % dos tokens: aviso de nome (sem aviso de preço)', () => {
    const heard = words('Feijão Carioca por vinte e quatro reais e noventa centavos');
    const check = checkSpoken(heard, [beat]).get('o1')!;
    expect(check).toMatchObject({ priceOk: true, nameOk: false });
    expect(spokenWarnings(new Map([['o1', check]]), new Map()).map((x) => x.code)).toEqual([
      'SPOKEN_NAME_MISMATCH',
    ]);
  });

  it('só as palavras da janela do beat contam (preço certo no beat vizinho não salva)', () => {
    const heard = [
      ...words('Arroz Tio João por vinte e quatro reais e nove centavos', 0),
      ...words('Feijão por vinte e quatro reais e noventa centavos', 6),
    ];
    expect(checkSpoken(heard, [beat]).get('o1')?.priceOk).toBe(false);
  });

  it('abertura e fechamento não têm conferência', () => {
    expect(checkSpoken([], [{ beatId: 'a', kind: 'opening', startMs: 0, endMs: 1000 }]).size).toBe(
      0,
    );
  });
});
