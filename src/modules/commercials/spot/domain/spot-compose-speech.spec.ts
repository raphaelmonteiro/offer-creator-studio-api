import { composeBlock } from './spot-compose-descriptor.testutil';
import { composedSpeechLines } from './spot-compose-speech';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';

const OPENING = 'Olá! Aqui é o Fazendeiro, do Mercado Bom Preço. Olha só as ofertas da semana!';
const CLOSING = 'Corre pro Bom Preço! Ofertas válidas até domingo, na Rua das Flores, 120.';

const textsOf = (descriptor = speechExampleDescriptor()) =>
  composedSpeechLines(descriptor).map((line) => line.text);

describe('composedSpeechLines (a fala da peça composta)', () => {
  it('peça de exemplo: abertura, as cinco ofertas na ordem e o fechamento', () => {
    expect(textsOf()).toEqual([
      OPENING,
      'Papel Higiênico 12 rolos, por dezoito reais e noventa centavos',
      'Macarrão Espaguete 500g, por quatro reais e vinte e nove centavos',
      'Frango Assado, por vinte e nove reais e noventa centavos',
      'Cupim Bovino, por trinta e nove reais e noventa centavos',
      'Arroz Tipo 1 5kg, por vinte e quatro reais e noventa centavos',
      CLOSING,
    ]);
  });

  it('a oferta leva o id do card, o nome e o preço; abertura e fechamento só o texto', () => {
    const lines = composedSpeechLines(speechExampleDescriptor());
    expect(lines[0]).toEqual({ kind: 'opening', text: OPENING });
    expect(lines[1]).toEqual({
      kind: 'offer',
      cardId: '00000000-0000-4000-8000-000000000031',
      name: 'Papel Higiênico 12 rolos',
      price: '18,90',
      text: 'Papel Higiênico 12 rolos, por dezoito reais e noventa centavos',
    });
    expect(lines[6]).toEqual({ kind: 'closing', text: CLOSING });
  });

  it('o preço "de" não é falado', () => {
    const descriptor = speechExampleDescriptor();
    composeBlock(descriptor, 'offers').cards[3].originalPrice = '46,90';
    const spoken = textsOf(descriptor).join(' ');
    expect(spoken).not.toContain('quarenta e seis');
    expect(spoken).toContain('Cupim Bovino, por trinta e nove reais e noventa centavos');
  });

  it('abertura vazia: a fala começa pela primeira oferta', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    const lines = composedSpeechLines(descriptor);
    expect(lines[0]).toMatchObject({ kind: 'offer', name: 'Papel Higiênico 12 rolos' });
    expect(lines).toHaveLength(6);
  });

  it('fechamento só com espaços: a fala termina na última oferta', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.closing.text = '   ';
    const lines = composedSpeechLines(descriptor);
    expect(lines.at(-1)).toMatchObject({ kind: 'offer', name: 'Arroz Tipo 1 5kg' });
    expect(lines).toHaveLength(6);
  });

  it('ordem trocada: "Frango Assado" com spokenOrder 1 é a primeira oferta, com o id do card', () => {
    const descriptor = speechExampleDescriptor();
    const { cards } = composeBlock(descriptor, 'offers');
    cards[0].spokenOrder = 3;
    cards[2].spokenOrder = 1;
    cards[1].spokenOrder = 2;
    const offers = composedSpeechLines(descriptor).filter((line) => line.kind === 'offer');
    expect(offers.map((line) => line.name)).toEqual([
      'Frango Assado',
      'Macarrão Espaguete 500g',
      'Papel Higiênico 12 rolos',
      'Cupim Bovino',
      'Arroz Tipo 1 5kg',
    ]);
    expect(offers[0]).toMatchObject({ cardId: cards[2].id });
  });

  it('a ordem vem de spokenOrder e não da posição do card no bloco', () => {
    const descriptor = speechExampleDescriptor();
    composeBlock(descriptor, 'offers').cards.reverse();
    const names = composedSpeechLines(descriptor)
      .filter((line) => line.kind === 'offer')
      .map((line) => line.name);
    expect(names[0]).toBe('Papel Higiênico 12 rolos');
    expect(names[4]).toBe('Arroz Tipo 1 5kg');
  });

  it('bloco escondido: a fala não tem oferta, só a abertura e o fechamento', () => {
    const descriptor = speechExampleDescriptor();
    composeBlock(descriptor, 'offers').visible = false;
    expect(composedSpeechLines(descriptor).map((line) => line.kind)).toEqual([
      'opening',
      'closing',
    ]);
  });

  it('card só na tela não fala', () => {
    const descriptor = speechExampleDescriptor();
    const spoken = composedSpeechLines(descriptor).map((line) => line.text);
    expect(spoken.join(' ')).not.toContain('Café Torrado');
    composeBlock(descriptor, 'offers').cards[1].spokenOrder = null;
    expect(textsOf(descriptor).join(' ')).not.toContain('Macarrão');
  });

  it('sem card falado nem texto, a fala é vazia', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    descriptor.speech.closing.text = '';
    composeBlock(descriptor, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    expect(composedSpeechLines(descriptor)).toEqual([]);
  });
});
