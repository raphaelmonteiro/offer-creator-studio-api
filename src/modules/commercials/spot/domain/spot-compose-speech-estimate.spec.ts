import { composeBlock } from './spot-compose-descriptor.testutil';
import { composedSpeechLines } from './spot-compose-speech';
import { estimateComposedSpeechS } from './spot-compose-speech-estimate';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { estimateScriptMs } from './spot-quote';

describe('estimateComposedSpeechS (duração estimada da fala, sem TTS)', () => {
  it('peça de exemplo: 31,3 s (7 falas e 7 intervalos de 0,2 s)', () => {
    expect(estimateComposedSpeechS(speechExampleDescriptor())).toBe(31.3);
  });

  it('é a conta da cotação: estimateScriptMs com uma edição nova por fala, em segundos', () => {
    const descriptor = speechExampleDescriptor();
    const edits = composedSpeechLines(descriptor).map((line) => ({
      oldDurationMs: null,
      newText: line.text,
    }));
    expect(estimateComposedSpeechS(descriptor)).toBe(
      estimateScriptMs({ totalMs: 0, edits }) / 1000,
    );
  });

  it('uma oferta sem textos: 4,3 s', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    descriptor.speech.closing.text = '';
    composeBlock(descriptor, 'offers').cards.forEach((card, index) => {
      if (index > 0) card.spokenOrder = null;
    });
    expect(estimateComposedSpeechS(descriptor)).toBe(4.3);
  });

  it('sem card falado nem texto: 0, e não 1 s nem null', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    descriptor.speech.closing.text = '  ';
    composeBlock(descriptor, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    expect(estimateComposedSpeechS(descriptor)).toBe(0);
  });

  it('bloco escondido: só a abertura e o fechamento entram (5,1 s + 4,9 s + 2 intervalos)', () => {
    const descriptor = speechExampleDescriptor();
    composeBlock(descriptor, 'offers').visible = false;
    expect(estimateComposedSpeechS(descriptor)).toBe(10.4);
  });

  it('uma oferta que passa a "só na tela" tira da conta a fala dela (4,1 s e o intervalo)', () => {
    const descriptor = speechExampleDescriptor();
    const withoutArroz = speechExampleDescriptor();
    composeBlock(withoutArroz, 'offers').cards[4].spokenOrder = null;
    expect(estimateComposedSpeechS(descriptor) - estimateComposedSpeechS(withoutArroz)).toBeCloseTo(
      4.3,
      5,
    );
  });

  it('sem chamada paga: nenhuma requisição de rede na conta', () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    try {
      estimateComposedSpeechS(speechExampleDescriptor());
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
