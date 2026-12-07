import { composeBlock } from './spot-compose-descriptor.testutil';
import { composeConfigFixture } from './spot-compose-rules.testutil';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { composeVideoCostOf } from './spot-compose-video-cost';
import { composeVideoOf } from './spot-compose-video-of';
import { spotEngines } from './spot-engine-config';

const document = speechExampleDescriptor();
const speechOf = (estimatedS: number) => ({ estimatedS, minS: 15, maxS: 30 });

const costAt = (
  estimatedS: number,
  config = composeConfigFixture(),
  tier: 'economico' | 'premium' = 'economico',
) => composeVideoCostOf({ tier, config, document, speech: speechOf(estimatedS) });

describe('composeVideoCostOf (o teto de hoje sobre a estimativa do rascunho)', () => {
  it('a base do teto são os clipes das 2 tomadas: 24 s no Econômico dão US$ 2,40', () => {
    expect(costAt(24)).toMatchObject({ clipsUsd: 2.4, overCeiling: false, reason: null });
  });

  it('30 s no Econômico passam do teto de US$ 3 (3,00 de clipes mais 0,006 de inspeção), e a estimativa sai assim mesmo', () => {
    const cost = costAt(30);
    expect(cost).toMatchObject({ clipsUsd: 3, overCeiling: true, reason: null });
    expect(cost.estimateUsd).toBeGreaterThan(3);
    expect(
      composeVideoOf({
        tier: 'economico',
        config: composeConfigFixture(),
        document,
        speech: speechOf(30),
      }),
    ).toMatchObject({ estimateUsd: cost.estimateUsd, takes: 2, ceilingUsd: 3 });
  });

  it('29 s ainda cabem no teto do Econômico', () => {
    expect(costAt(29).overCeiling).toBe(false);
  });

  it('o teto é o da configuração do modo: baixar para US$ 2 faz 24 s passarem; subir para US$ 4 deixa 30 s passar', () => {
    expect(
      costAt(24, composeConfigFixture({ tierCeilingUsd: { economico: 2, premium: 7 } })),
    ).toMatchObject({
      overCeiling: true,
    });
    expect(
      costAt(30, composeConfigFixture({ tierCeilingUsd: { economico: 4, premium: 7 } })),
    ).toMatchObject({
      overCeiling: false,
    });
  });

  it('no exato do teto não passa (a mesma folga de checkTierCeiling): clipes 2,40 mais inspeção 0,006 num teto de 2,406', () => {
    const config = composeConfigFixture({ tierCeilingUsd: { economico: 2.406, premium: 7 } });
    expect(costAt(24, config).overCeiling).toBe(false);
    const lower = composeConfigFixture({ tierCeilingUsd: { economico: 2.405, premium: 7 } });
    expect(costAt(24, lower).overCeiling).toBe(true);
  });

  it('Premium: 30 s (US$ 6,30 de clipes) cabem no teto de US$ 7 e passam de um teto de US$ 6, como o Econômico', () => {
    const engines = spotEngines({ MC_SPOT_PREMIUM_ENABLED: 'true' } as NodeJS.ProcessEnv);
    const config = composeConfigFixture({ engines });
    expect(costAt(30, config, 'premium')).toMatchObject({ clipsUsd: 6.3, overCeiling: false });
    const stricter = composeConfigFixture({
      engines,
      tierCeilingUsd: { economico: 3, premium: 6 },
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
