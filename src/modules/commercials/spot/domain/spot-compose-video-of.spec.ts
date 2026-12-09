import { composeBlock } from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeConfigFixture } from './spot-compose-rules.testutil';
import { composedSpeechLines } from './spot-compose-speech';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { composeVideoOf } from './spot-compose-video-of';
import { spotEngines } from './spot-engine-config';
import type { SpotComposeSpeechEstimate } from './spot-compose-speech-of';

/**
 * O descritor de exemplo da fala com exatamente `letters` letras faladas (a abertura completa o que as ofertas não têm),
 * deixando só os `spokenCards` primeiros cards falados quando o número é dado.
 */
function descriptorWithLetters(letters: number, spokenCards = 5): SpotComposeDescriptor {
  const descriptor = speechExampleDescriptor();
  composeBlock(descriptor, 'offers').cards.forEach((card) => {
    if (card.spokenOrder !== null && card.spokenOrder > spokenCards) card.spokenOrder = null;
  });
  descriptor.speech.opening.text = '';
  descriptor.speech.closing.text = '';
  const offersLetters = composedSpeechLines(descriptor).reduce(
    (sum, line) => sum + line.text.length,
    0,
  );
  descriptor.speech.opening.text = 'a'.repeat(letters - offersLetters);
  return descriptor;
}

const speechOf = (estimatedS: number): SpotComposeSpeechEstimate => ({
  estimatedS,
  minS: 15,
  maxS: 30,
});

const premiumConfig = () =>
  composeConfigFixture({
    engines: spotEngines({ MC_SPOT_PREMIUM_ENABLED: 'true' } as NodeJS.ProcessEnv),
    tiers: composeConfigFixture().tiers.map((tier) => ({ ...tier, available: true })),
  });

describe('composeVideoOf (o video das respostas do rascunho)', () => {
  it('Grade com 5 faladas: 24 s e 360 letras no Econômico dão 1,24, com 1 tomada e o teto do Econômico', () => {
    expect(
      composeVideoOf({
        tier: 'economico',
        config: composeConfigFixture(),
        document: descriptorWithLetters(360),
        speech: speechOf(24),
      }),
    ).toEqual({
      estimateUsd: 1.24,
      durationS: 24,
      takes: 1,
      ceilingUsd: 3,
      unavailableReason: null,
    });
  });

  it('Premium: o mesmo rascunho dá 2,56 (OmniHuman, segundo cheio) e o teto do Premium', () => {
    expect(
      composeVideoOf({
        tier: 'premium',
        config: premiumConfig(),
        document: descriptorWithLetters(360),
        speech: speechOf(24),
      }),
    ).toEqual({
      estimateUsd: 2.56,
      durationS: 24,
      takes: 1,
      ceilingUsd: 7,
      unavailableReason: null,
    });
  });

  it('16 s com 240 letras dão 0,83 (0,80 do clipe, 0,003 da inspeção, 0,0192 da fala e 0,0018 da conferência)', () => {
    const video = composeVideoOf({
      tier: 'economico',
      config: composeConfigFixture(),
      document: descriptorWithLetters(240, 2),
      speech: speechOf(16),
    });
    expect(video).toMatchObject({ estimateUsd: 0.83, durationS: 16, takes: 1 });
  });

  it('a tarifa do ambiente muda a conta (a estimativa lê o mesmo registro da cotação)', () => {
    const config = composeConfigFixture({
      engines: spotEngines({
        MC_SPOT_ENGINE_ECONOMICO: 'usdPerS=0.1',
      } as NodeJS.ProcessEnv),
    });
    const video = composeVideoOf({
      tier: 'economico',
      config,
      document: descriptorWithLetters(360),
      speech: speechOf(20),
    });
    expect(video.estimateUsd).toBe(2.04);
  });

  it('o centavo sobe sempre: 1,234467 vira 1,24, nunca 1,23', () => {
    const video = composeVideoOf({
      tier: 'economico',
      config: composeConfigFixture(),
      document: descriptorWithLetters(360),
      speech: speechOf(24),
    });
    expect(video.estimateUsd).toBeGreaterThan(1.2344);
    expect(video.estimateUsd).toBe(1.24);
  });

  it('sem nada falado: tudo null e no_speech', () => {
    const document = speechExampleDescriptor();
    composeBlock(document, 'offers').visible = false;
    document.speech.opening.text = '';
    document.speech.closing.text = '';
    expect(
      composeVideoOf({
        tier: 'economico',
        config: composeConfigFixture(),
        document,
        speech: speechOf(0),
      }),
    ).toEqual({
      estimateUsd: null,
      durationS: null,
      takes: null,
      ceilingUsd: 3,
      unavailableReason: 'no_speech',
    });
  });

  it('sem nenhuma oferta falada, só com abertura e fechamento: tem estimativa', () => {
    const document = speechExampleDescriptor();
    composeBlock(document, 'offers').visible = false;
    const video = composeVideoOf({
      tier: 'economico',
      config: composeConfigFixture({ durationS: { min: 0, max: 30 } }),
      document,
      speech: { estimatedS: 8, minS: 0, maxS: 30 },
    });
    expect(video).toMatchObject({ durationS: 8, unavailableReason: null });
    expect(video.estimateUsd).toEqual(expect.any(Number));
  });

  it('no limite: 15,0 e 30,0 s dão estimativa, com a duração inteira', () => {
    const config = composeConfigFixture();
    const document = descriptorWithLetters(360);
    const at = (estimatedS: number) =>
      composeVideoOf({ tier: 'economico', config, document, speech: speechOf(estimatedS) });
    expect(at(15)).toMatchObject({ durationS: 15, unavailableReason: null });
    expect(at(15).estimateUsd).toEqual(expect.any(Number));
    expect(at(30)).toMatchObject({ durationS: 30, unavailableReason: null });
    expect(at(30).estimateUsd).toEqual(expect.any(Number));
  });

  it('acima do máximo (31 s): null, a duração e duration_out_of_range', () => {
    const video = composeVideoOf({
      tier: 'economico',
      config: composeConfigFixture(),
      document: descriptorWithLetters(360),
      speech: speechOf(31),
    });
    expect(video).toEqual({
      estimateUsd: null,
      durationS: 31,
      takes: null,
      ceilingUsd: 3,
      unavailableReason: 'duration_out_of_range',
    });
  });

  it('os limites vêm do speech: minS e maxS da configuração valem, não 15 e 30 fixos', () => {
    const video = composeVideoOf({
      tier: 'economico',
      config: composeConfigFixture({ durationS: { min: 10, max: 40 } }),
      document: descriptorWithLetters(360),
      speech: { estimatedS: 12, minS: 10, maxS: 40 },
    });
    expect(video).toMatchObject({ durationS: 12, unavailableReason: null });
    expect(video.estimateUsd).toEqual(expect.any(Number));
  });

  it('qualidade indisponível: Premium sem o motor liberado dá null e tier_unavailable, com a duração', () => {
    expect(
      composeVideoOf({
        tier: 'premium',
        config: composeConfigFixture(),
        document: descriptorWithLetters(360),
        speech: speechOf(24),
      }),
    ).toEqual({
      estimateUsd: null,
      durationS: 24,
      takes: null,
      ceilingUsd: 7,
      unavailableReason: 'tier_unavailable',
    });
  });
});
