import { SpotBeat } from './spot-document';
import {
  applyLexicon,
  assertBeatsSpeakable,
  beatSpokenText,
  beatTtsText,
  offerSpokenText,
} from './spot-beats';

const offer = (price: string, over: Partial<SpotBeat> = {}): SpotBeat =>
  ({
    id: 'o1',
    kind: 'offer',
    productId: 'p1',
    snapshot: {
      name: 'Arroz Tio João 5kg',
      price,
      originalPrice: '29,90',
      unit: null,
      imageUrl: null,
    },
    spoken: 'texto adulterado que ninguém deve falar',
    ...over,
  }) as SpotBeat;

describe('beats de oferta pelo catálogo (design 10.1)', () => {
  it('24,90 → nome, por vinte e quatro reais e noventa centavos (só o preço promocional)', () => {
    expect(offerSpokenText({ name: 'Arroz Tio João 5kg', price: '24,90' })).toBe(
      'Arroz Tio João 5kg, por vinte e quatro reais e noventa centavos',
    );
  });

  it('o texto falado é recalculado do catálogo: o campo `spoken` do documento não é fonte', () => {
    expect(beatSpokenText(offer('24,90'))).toMatch(/^Arroz Tio João 5kg, por vinte e quatro reais/);
    expect(beatSpokenText(offer('24,90'))).not.toMatch(/adulterado/);
  });

  it('abertura e fechamento falam o texto livre como está', () => {
    expect(beatSpokenText({ id: 'a', kind: 'opening', text: 'Olha as ofertas!' })).toBe(
      'Olha as ofertas!',
    );
  });
});

describe('applyLexicon — léxico da Bíblia só no TTS', () => {
  const lexicon = [{ term: 'Piccin', say: 'Pitchín' }];

  it('troca palavra inteira, sem diferenciar maiúsculas', () => {
    expect(applyLexicon('Venha ao Mercado PICCIN, o piccin!', lexicon)).toBe(
      'Venha ao Mercado Pitchín, o Pitchín!',
    );
  });

  it('não troca pedaço de outra palavra', () => {
    expect(applyLexicon('Piccinotto e Piccin', lexicon)).toBe('Piccinotto e Pitchín');
  });

  it('o texto mostrado ao usuário não muda; só o enviado ao TTS', () => {
    const beat: SpotBeat = { id: 'f', kind: 'closing', text: 'Mercado Piccin' };
    expect(beatSpokenText(beat)).toBe('Mercado Piccin');
    expect(beatTtsText(beat, lexicon)).toBe('Mercado Pitchín');
  });

  it('termo com caractere especial de regex é tratado como texto', () => {
    expect(applyLexicon('Super (Bom) hoje', [{ term: '(Bom)', say: 'bão' }])).toBe(
      'Super bão hoje',
    );
  });
});

describe('assertBeatsSpeakable — antes de qualquer chamada paga', () => {
  it('recusa preço digitado na abertura/fechamento (Tudo por R$ 9,99 hoje)', () => {
    const beats: SpotBeat[] = [{ id: 'a', kind: 'opening', text: 'Tudo por R$ 9,99 hoje' }];
    expect(() => assertBeatsSpeakable(beats)).toThrow(
      expect.objectContaining({
        code: 'SPOT_TEXT_HAS_PRICE',
        details: expect.objectContaining({ field: 'opening' }),
      }),
    );
  });

  it('recusa preço de catálogo ilegível em vez de falar lixo', () => {
    expect(() => assertBeatsSpeakable([offer('abc')])).toThrow(
      expect.objectContaining({ code: 'SPOT_OFFER_PRICE_UNREADABLE' }),
    );
  });

  it('aceita ofertas legíveis e textos sem preço', () => {
    expect(() =>
      assertBeatsSpeakable([
        { id: 'a', kind: 'opening', text: 'Olha as ofertas!' },
        offer('5,89'),
        { id: 'f', kind: 'closing', text: 'Venha conhecer o mercado.' },
      ]),
    ).not.toThrow();
  });
});
