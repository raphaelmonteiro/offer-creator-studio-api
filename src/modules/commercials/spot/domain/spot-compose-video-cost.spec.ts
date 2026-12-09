import { composeBlock } from './spot-compose-descriptor.testutil';
import { composeConfigFixture } from './spot-compose-rules.testutil';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { composeVideoCostOf } from './spot-compose-video-cost';
import { composeVideoOf } from './spot-compose-video-of';
import { spotEngines } from './spot-engine-config';

const document = speechExampleDescriptor();
const speechOf = (estimatedS: number) => ({ estimatedS, minS: 15, maxS: 30 });

/** Um teto que a fala de 30 s (1,50 de clipe e 0,003 de inspeção) ainda passa, com uma tomada por rodada. */
const tight = () => composeConfigFixture({ tierCeilingUsd: { economico: 1.5, premium: 7 } });

const costAt = (
  estimatedS: number,
  config = composeConfigFixture(),
  tier: 'economico' | 'premium' = 'economico',
) => composeVideoCostOf({ tier, config, document, speech: speechOf(estimatedS) });

describe('composeVideoCostOf (o teto de hoje sobre a estimativa do rascunho)', () => {
  it('a base do teto é o clipe da única tomada: 24 s no Econômico dão US$ 1,20', () => {
    expect(costAt(24)).toMatchObject({ clipsUsd: 1.2, overCeiling: false, reason: null });
  });

  it('30 s no Econômico passam de um teto de US$ 1,50 (1,50 de clipe mais 0,003 de inspeção), e a estimativa sai assim mesmo', () => {
    const cost = costAt(30, tight());
    expect(cost).toMatchObject({ clipsUsd: 1.5, overCeiling: true, reason: null });
    expect(cost.estimateUsd).toBeGreaterThan(1.5);
    expect(
      composeVideoOf({ tier: 'economico', config: tight(), document, speech: speechOf(30) }),
    ).toMatchObject({ estimateUsd: cost.estimateUsd, takes: 1, ceilingUsd: 1.5 });
  });

  it('29 s ainda cabem no teto de US$ 1,50', () => {
    expect(costAt(29, tight()).overCeiling).toBe(false);
  });

  it('o teto é o da configuração do modo: baixar para US$ 1 faz 24 s passarem; subir para US$ 2 deixa 30 s passar', () => {
    expect(
      costAt(24, composeConfigFixture({ tierCeilingUsd: { economico: 1, premium: 7 } })),
    ).toMatchObject({
      overCeiling: true,
    });
    expect(
      costAt(30, composeConfigFixture({ tierCeilingUsd: { economico: 2, premium: 7 } })),
    ).toMatchObject({
      overCeiling: false,
    });
  });

  it('no exato do teto não passa (a mesma folga de checkTierCeiling): clipe 1,20 mais inspeção 0,003 num teto de 1,203', () => {
    const config = composeConfigFixture({ tierCeilingUsd: { economico: 1.203, premium: 7 } });
    expect(costAt(24, config).overCeiling).toBe(false);
    const lower = composeConfigFixture({ tierCeilingUsd: { economico: 1.202, premium: 7 } });
    expect(costAt(24, lower).overCeiling).toBe(true);
  });

  it('Premium: 30 s (US$ 3,15 de clipe) cabem no teto de US$ 7 e passam de um teto de US$ 3, como o Econômico no de US$ 1,50', () => {
    const engines = spotEngines({ MC_SPOT_PREMIUM_ENABLED: 'true' } as NodeJS.ProcessEnv);
    const config = composeConfigFixture({ engines });
    expect(costAt(30, config, 'premium')).toMatchObject({ clipsUsd: 3.15, overCeiling: false });
    const stricter = composeConfigFixture({
      engines,
      tierCeilingUsd: { economico: 1.5, premium: 3 },
    });
    expect(costAt(30, stricter, 'premium').overCeiling).toBe(true);
    expect(costAt(30, stricter, 'economico').overCeiling).toBe(true);
  });

  it('sem estimativa não há teto a passar: clipsUsd e overCeiling ficam vazios nos três motivos', () => {
    const empty = speechExampleDescriptor();
    composeBlock(empty, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    empty.speech.opening.text = '';
    empty.speech.closing.text = '';
    expect(
      composeVideoCostOf({
        tier: 'economico',
        config: composeConfigFixture(),
        document: empty,
        speech: speechOf(30),
      }),
    ).toMatchObject({ clipsUsd: null, overCeiling: false, reason: 'no_speech' });
    expect(costAt(31)).toMatchObject({
      clipsUsd: null,
      overCeiling: false,
      reason: 'duration_out_of_range',
    });
    expect(costAt(24, composeConfigFixture(), 'premium')).toMatchObject({
      clipsUsd: null,
      overCeiling: false,
      reason: 'tier_unavailable',
    });
  });
});
