import { composeBlock } from './spot-compose-descriptor.testutil';
import { composeSpeechOf } from './spot-compose-speech-of';
import { composeConfigFixture } from './spot-compose-rules.testutil';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';

describe('composeSpeechOf (o speech das respostas do rascunho)', () => {
  it('peça de exemplo: estimatedS 31,3, com minS e maxS de spot.durationS', () => {
    expect(composeSpeechOf(speechExampleDescriptor(), composeConfigFixture())).toEqual({
      estimatedS: 31.3,
      minS: 15,
      maxS: 30,
    });
  });

  it('sem fala: estimatedS é 0, e não null', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    descriptor.speech.closing.text = '';
    composeBlock(descriptor, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    expect(composeSpeechOf(descriptor, composeConfigFixture()).estimatedS).toBe(0);
  });

  it('minS e maxS acompanham a configuração e não mudam a estimativa', () => {
    const config = composeConfigFixture({ durationS: { min: 12, max: 25 } });
    expect(composeSpeechOf(speechExampleDescriptor(), config)).toEqual({
      estimatedS: 31.3,
      minS: 12,
      maxS: 25,
    });
  });
});
