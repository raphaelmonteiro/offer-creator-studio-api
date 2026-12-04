import { assertSpotEnv, parseSpotConfig } from './spot-engine-config';

describe('parseSpotConfig: fundo por IA do modo "Compor a peça" (change 58)', () => {
  describe('MC_SPOT_BACKGROUND_ESTIMATE_USD', () => {
    it('Valor padrão: ausente ou em branco vale 0.13', () => {
      expect(parseSpotConfig({}).backgroundEstimateUsd).toBe(0.13);
      expect(parseSpotConfig({ MC_SPOT_BACKGROUND_ESTIMATE_USD: '  ' }).backgroundEstimateUsd).toBe(
        0.13,
      );
    });

    it.each([
      ['0.2', 0.2],
      ['0', 0],
      [' 1 ', 1],
    ])('aceita %p', (raw, expected) => {
      expect(parseSpotConfig({ MC_SPOT_BACKGROUND_ESTIMATE_USD: raw }).backgroundEstimateUsd).toBe(
        expected,
      );
    });

    it.each(['abc', '-1', 'Infinity', 'NaN', '0,13'])(
      'Valor mal escrito: %p derruba o boot citando a variável',
      (raw) => {
        const env = { MC_SPOT_BACKGROUND_ESTIMATE_USD: raw };
        expect(() => parseSpotConfig(env)).toThrow(/MC_SPOT_BACKGROUND_ESTIMATE_USD/);
        expect(() => assertSpotEnv(env)).toThrow(/MC_SPOT_BACKGROUND_ESTIMATE_USD/);
      },
    );
  });

  describe('MC_SPOT_BACKGROUND_PROVIDER', () => {
    it('Mock por padrão: ausente e em branco valem mock', () => {
      expect(parseSpotConfig({}).backgroundProvider).toBe('mock');
      expect(parseSpotConfig({ MC_SPOT_BACKGROUND_PROVIDER: ' ' }).backgroundProvider).toBe('mock');
    });

    it.each([
      ['mock', 'mock'],
      ['scene', 'scene'],
      [' Scene ', 'scene'],
    ])('aceita %p', (raw, expected) => {
      expect(parseSpotConfig({ MC_SPOT_BACKGROUND_PROVIDER: raw }).backgroundProvider).toBe(
        expected,
      );
    });

    it.each(['openai', 'real', 'template'])(
      'Valor mal escrito do provedor: %p derruba o boot citando a variável e os aceitos',
      (raw) => {
        const env = { MC_SPOT_BACKGROUND_PROVIDER: raw };
        expect(() => parseSpotConfig(env)).toThrow(/MC_SPOT_BACKGROUND_PROVIDER.*mock, scene/);
        expect(() => assertSpotEnv(env)).toThrow(/MC_SPOT_BACKGROUND_PROVIDER/);
      },
    );
  });
});
