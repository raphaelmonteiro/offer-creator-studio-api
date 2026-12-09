import { parseSpotConfig, spotEngines } from './spot-engine-config';
import {
  assertTierCeiling,
  checkTierCeiling,
  nearestAspectRatio,
  planSpotEngine,
  SpotPlanError,
} from './spot-planner';

const config = parseSpotConfig({});
const on = spotEngines({ MC_SPOT_PREMIUM_ENABLED: 'true', MC_SPOT_ENGINE_H3_ENABLED: 'true' });
const off = spotEngines({});
const base = {
  tier: 'economico' as const,
  origin: 'mascot' as const,
  mode: 'over_art' as const,
  config,
};

function refusal(fn: () => unknown): SpotPlanError {
  try {
    fn();
  } catch (e) {
    return e as SpotPlanError;
  }
  throw new Error('não recusou');
}

describe('planSpotEngine', () => {
  it('Hedra: cotação exata do clipe (18,181 s e 27,324 s), uma tomada', () => {
    expect(planSpotEngine({ ...base, audioMs: 18181, engines: off }).estimatedUsd).toBeCloseTo(
      0.90905,
      6,
    );
    expect(planSpotEngine({ ...base, audioMs: 27324, engines: off }).estimatedUsd).toBeCloseTo(
      1.3662,
      6,
    );
  });

  it('OmniHuman: segundos arredondados para cima (19 s e 28 s)', () => {
    const p = planSpotEngine({ ...base, tier: 'premium', audioMs: 18181, engines: on });
    expect(p.engine.key).toBe('omnihuman_v2');
    expect(p.estimatedUsd).toBeCloseTo(1.995, 6);
    expect(
      planSpotEngine({ ...base, tier: 'premium', audioMs: 27324, engines: on }).estimatedUsd,
    ).toBeCloseTo(2.94, 6);
    expect(p.resolution).toBeNull();
  });

  it('premium desligado: 422 SPOT_TIER_UNAVAILABLE', () => {
    const e = refusal(() =>
      planSpotEngine({ ...base, tier: 'premium', audioMs: 18000, engines: off }),
    );
    expect(e).toMatchObject({ code: 'SPOT_TIER_UNAVAILABLE', status: 422 });
  });

  it('quadro cheio exige fundoPreservado: Hedra recusa, OmniHuman aceita', () => {
    expect(
      refusal(() => planSpotEngine({ ...base, mode: 'full_frame', audioMs: 18000, engines: off }))
        .code,
    ).toBe('SPOT_MODE_UNAVAILABLE_FOR_ENGINE');
    const p = planSpotEngine({
      ...base,
      tier: 'premium',
      mode: 'full_frame',
      audioMs: 18000,
      engines: on,
    });
    expect(p.engine.key).toBe('omnihuman_v2');
  });

  it('H3 ligado é o motor do logo econômico; mascote segue na Hedra', () => {
    expect(
      planSpotEngine({ ...base, origin: 'logo', audioMs: 15000, engines: on }).engine.key,
    ).toBe('h3_max');
    expect(
      planSpotEngine({ ...base, origin: 'mascot', audioMs: 15000, engines: on }).engine.key,
    ).toBe('hedra_c3');
    expect(
      planSpotEngine({ ...base, origin: 'logo', audioMs: 15000, engines: off }).engine.key,
    ).toBe('hedra_c3');
  });

  it('H3 de 18 s é recusado pelo motor antes de qualquer chamada', () => {
    const e = refusal(() =>
      planSpotEngine({ ...base, origin: 'logo', audioMs: 18000, engines: on }),
    );
    expect(e.code).toBe('SPOT_DURATION_OUT_OF_RANGE');
    expect(e.details).toMatchObject({
      limitedBy: 'engine',
      maxS: 15,
      hint: 'shorten_script',
      excessS: 3,
    });
    expect(e.message).toContain('até 15 s');
  });

  it('faixa do produto: abaixo de 15 s e acima de 30 s', () => {
    const curta = refusal(() => planSpotEngine({ ...base, audioMs: 10000, engines: off }));
    expect(curta.details).toMatchObject({
      limitedBy: 'product',
      minS: 15,
      missingS: 5,
      hint: 'lengthen_script',
    });
    const longa = refusal(() => planSpotEngine({ ...base, audioMs: 31000, engines: off }));
    expect(longa.details).toMatchObject({ limitedBy: 'product', maxS: 30, excessS: 1 });
  });

  it('H3 completa com silêncio até 5,15 s quando o produto permite fala curta', () => {
    const cfg = parseSpotConfig({ MC_SPOT_AUDIO_MIN_S: '5' });
    const p = planSpotEngine({ ...base, origin: 'logo', audioMs: 5100, engines: on, config: cfg });
    expect(p.requestAudioMs).toBe(5150);
    expect(p.estimatedUsd).toBeCloseTo(0.08 * 5.15, 6);
  });

  it('prompt: Hedra obrigatório; H3 sem prompt devolve PRESET_NOT_APPLIED', () => {
    expect(planSpotEngine({ ...base, audioMs: 18000, engines: off }).promptPlan).toEqual({
      send: true,
      required: true,
    });
    expect(
      planSpotEngine({ ...base, origin: 'logo', audioMs: 15000, engines: on }).promptPlan,
    ).toEqual({
      send: false,
      required: false,
      note: 'PRESET_NOT_APPLIED',
    });
  });

  it('aspecto: razão suportada mais próxima só para motor com aspectRatios', () => {
    expect(nearestAspectRatio(0.8, ['1:1', '4:3', '3:4', '16:9'])).toBe('3:4');
    expect(
      planSpotEngine({ ...base, audioMs: 18000, regionRatio: 1.0, engines: off }).aspectRatio,
    ).toBe('1:1');
    expect(
      planSpotEngine({ ...base, tier: 'premium', audioMs: 18000, regionRatio: 1.0, engines: on })
        .aspectRatio,
    ).toBeNull();
  });
});

describe('teto do tier', () => {
  it('Hedra 720p de 27,324 s passa; Hedra 1080p de 27,324 s (3,415 > 3,00) é bloqueada', () => {
    expect(checkTierCeiling({ tier: 'economico', clipsUsd: 2.7324, config })).toBeNull();
    expect(checkTierCeiling({ tier: 'economico', clipsUsd: 3.415, config })).toMatchObject({
      code: 'SPOT_TIER_CEILING_EXCEEDED',
    });
  });
  it('inclui a inspeção da rodada (1 × 0,003) e usa o teto próprio do premium', () => {
    expect(checkTierCeiling({ tier: 'economico', clipsUsd: 2.997, config })).toBeNull();
    expect(checkTierCeiling({ tier: 'economico', clipsUsd: 2.998, config })).not.toBeNull();
    expect(checkTierCeiling({ tier: 'premium', clipsUsd: 5.88, config })).toBeNull();
  });
  it('assert lança o mesmo código (confirm 422) e a mensagem não cita US$', () => {
    const e = refusal(() => assertTierCeiling({ tier: 'economico', clipsUsd: 4, config }));
    expect(e).toMatchObject({ code: 'SPOT_TIER_CEILING_EXCEEDED', status: 422 });
    expect(e.message).not.toMatch(/US\$|\$/);
  });
});
