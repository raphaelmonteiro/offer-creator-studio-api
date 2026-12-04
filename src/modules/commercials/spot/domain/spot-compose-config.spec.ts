import { SPOT_PRESETS } from './spot-document';
import { spotComposedConfig } from './spot-compose-config';
import { spotComposedConfigView } from './spot-config-view';
import { parseSpotConfig, spotEngines } from './spot-engine-config';

const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv =>
  ({ MC_FORMATS: 'spot', ...extra }) as NodeJS.ProcessEnv;

describe('spotComposedConfig', () => {
  it('sem o token spot em MC_FORMATS não há configuração', () => {
    expect(spotComposedConfig({ MC_FORMATS: 'scenes' } as NodeJS.ProcessEnv)).toBeNull();
  });

  it('traz os limites do spot.composed mais duração, teto de US$, qualidades e gestos', () => {
    const config = spotComposedConfig(env());
    expect(config).toMatchObject({
      ...spotComposedConfigView(parseSpotConfig(env())),
      tierCeilingUsd: { economico: 3, premium: 7 },
      presets: SPOT_PRESETS,
    });
    expect(config.durationS.min).toBeLessThan(config.durationS.max);
    expect(config.tiers.map((tier) => tier.id)).toEqual(['economico', 'premium']);
    expect(config.tiers[0].available).toBe(true);
  });

  it('traz as tarifas e o registro dos motores de hoje, que a estimativa do vídeo lê (62)', () => {
    const premium = { MC_SPOT_PREMIUM_ENABLED: 'true', MC_SPOT_TTS_USD_PER_1K_CHARS: '0.2' };
    const config = spotComposedConfig(env(premium));
    expect(config.engineConfig).toEqual(parseSpotConfig(env(premium)));
    expect(config.engineConfig.ttsUsdPer1kChars).toBe(0.2);
    expect(config.engines).toEqual(spotEngines(env(premium)));
    expect(config.engines.omnihuman_v2.enabled).toBe(true);
    expect(spotComposedConfig(env()).engines.omnihuman_v2.enabled).toBe(false);
  });

  it('os limites e o teto vêm das variáveis', () => {
    const config = spotComposedConfig(
      env({
        MC_SPOT_COMPOSED_CARDS_MAX: '5',
        MC_SPOT_BACKGROUND_MAX_PER_PIECE: '2',
        MC_SPOT_TIER_CEILING_PREMIUM_USD: '9',
      }),
    );
    expect(config).toMatchObject({
      cardsMax: 5,
      aiBackgroundsMax: 2,
      tierCeilingUsd: { premium: 9 },
    });
  });
});
