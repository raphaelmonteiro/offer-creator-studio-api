import { assertSpotEnv, parseSpotConfig, parseSpotEngine, spotEngines } from './spot-engine-config';
import { defaultSpotEngines } from './spot-engines';

describe('registro de capacidade dos motores do spot', () => {
  it('padrões: Hedra 720p ligada; premium e H3 desligados', () => {
    const e = spotEngines({});
    expect(e.hedra_c3).toMatchObject({
      enabled: true,
      resolution: '720p',
      usdPerS: 0.05,
      fundoPreservado: false,
    });
    expect(e.hedra_c3.prompt).toEqual({ supported: true, required: true });
    expect(e.hedra_c3.seed.supported).toBe(false);
    expect(e.omnihuman_v2.enabled).toBe(false);
    expect(e.h3_max.enabled).toBe(false);
    expect(e.h3_max.prompt.supported).toBe(false);
  });

  it('OmniHuman 2.0 não tem campo de resolução (D4) e habilita o quadro cheio', () => {
    const o = spotEngines({}).omnihuman_v2;
    expect(o.resolution).toBeNull();
    expect(o.resolutions).toEqual([]);
    expect(o.fundoPreservado).toBe(true);
  });

  it('flags ligam o premium e o H3; valor fora de true|false falha', () => {
    const e = spotEngines({ MC_SPOT_PREMIUM_ENABLED: 'true', MC_SPOT_ENGINE_H3_ENABLED: 'true' });
    expect(e.omnihuman_v2.enabled && e.h3_max.enabled).toBe(true);
    expect(() => spotEngines({ MC_SPOT_PREMIUM_ENABLED: 'sim' })).toThrow(
      /MC_SPOT_PREMIUM_ENABLED/,
    );
  });

  it('não altera as constantes ao sobrescrever (cópia)', () => {
    defaultSpotEngines().hedra_c3.usdPerS = 9;
    expect(defaultSpotEngines().hedra_c3.usdPerS).toBe(0.05);
  });

  it('override válido troca tarifa e resolução', () => {
    const e = spotEngines({
      MC_SPOT_ENGINE_ECONOMICO: 'usdPerS=0.0625;resolution=1080p;quoteRounding=ceil_second',
    });
    expect(e.hedra_c3).toMatchObject({
      usdPerS: 0.0625,
      resolution: '1080p',
      quoteRounding: 'ceil_second',
    });
  });

  it.each([
    ['chave desconhecida', 'foo=1', /chave desconhecida "foo"/],
    ['sem igual', 'usdPerS', /chave desconhecida/],
    ['model em branco', 'model=', /"model" em branco/],
    ['tarifa negativa', 'usdPerS=-1', /usdPerS/],
    ['tarifa NaN', 'usdPerS=abc', /usdPerS/],
    ['max <= min', 'minAudioS=10;maxAudioS=10', /maxAudioS/],
    ['resolução fora da lista', 'resolution=4k', /resolution/],
    ['arredondamento inválido', 'quoteRounding=up', /quoteRounding/],
  ])('configuração malformada (%s) derruba com erro legível', (_nome, valor, regex) => {
    expect(() => spotEngines({ MC_SPOT_ENGINE_ECONOMICO: valor })).toThrow(regex);
  });

  it('OmniHuman recusa resolution (motor sem o campo)', () => {
    const base = defaultSpotEngines().omnihuman_v2;
    expect(() =>
      parseSpotEngine('omnihuman_v2', base, { MC_SPOT_ENGINE_PREMIUM: 'resolution=720p' }),
    ).toThrow(/este motor não tem o campo/);
  });
});

describe('parseSpotConfig', () => {
  it('padrões do produto', () => {
    expect(parseSpotConfig({})).toEqual({
      audioMinS: 15,
      audioMaxS: 30,
      offersMax: 6,
      tierCeilingUsd: { economico: 3, premium: 7 },
      quoteTtlS: 1800,
      visionUsdPerCall: 0.003,
      ttsUsdPer1kChars: 0.08,
      sttModel: 'scribe_v2',
      sttUsdPerHour: 0.4,
      sttEnabled: true,
      balancePrecheck: true,
      downloadHosts: [
        '*.amazonaws.com',
        '*.cloudfront.net',
        '*.hedra.com',
        '*.fal.media',
        '*.fal.run',
      ],
      alignMinScore: 0.6,
      inspectionEnabled: true,
      composedEnabled: false,
      composedCardsMax: 12,
      backgroundMaxPerPiece: 15,
      backgroundProvider: 'mock',
      backgroundEstimateUsd: 0.13,
    });
  });
  it('limiar de alinhamento e inspeção por variável (valor inválido derruba)', () => {
    expect(
      parseSpotConfig({ MC_SPOT_ALIGN_MIN_SCORE: '0.7', MC_SPOT_INSPECTION: 'OFF' }),
    ).toMatchObject({ alignMinScore: 0.7, inspectionEnabled: false });
    expect(() => parseSpotConfig({ MC_SPOT_INSPECTION: 'talvez' })).toThrow(/MC_SPOT_INSPECTION/);
  });
  it('STT, pré-cheque e hosts de download vêm de variável (valor inválido derruba)', () => {
    const config = parseSpotConfig({
      MC_SPOT_STT_MODEL: 'scribe_v9',
      MC_SPOT_STT_ENABLED: 'false',
      MC_SPOT_HEDRA_BALANCE_PRECHECK: 'false',
      MC_SPOT_ENGINE_DOWNLOAD_HOSTS: 'a.com, *.B.com',
    });
    expect(config).toMatchObject({
      sttModel: 'scribe_v9',
      sttEnabled: false,
      balancePrecheck: false,
      downloadHosts: ['a.com', '*.b.com'],
    });
    expect(() => parseSpotConfig({ MC_SPOT_STT_ENABLED: 'talvez' })).toThrow(/MC_SPOT_STT_ENABLED/);
  });
  it('min >= max e número inválido derrubam', () => {
    expect(() => parseSpotConfig({ MC_SPOT_AUDIO_MIN_S: '30', MC_SPOT_AUDIO_MAX_S: '30' })).toThrow(
      /MC_SPOT_AUDIO_MAX_S/,
    );
    expect(() => parseSpotConfig({ MC_SPOT_OFFERS_MAX: 'x' })).toThrow(/MC_SPOT_OFFERS_MAX/);
    expect(() => parseSpotConfig({ MC_SPOT_TIER_CEILING_PREMIUM_USD: '-2' })).toThrow(
      /CEILING_PREMIUM/,
    );
  });
});

describe('parseSpotConfig: modo "Compor a peça" (change 56)', () => {
  it('flag ligada e limites válidos entram na configuração', () => {
    expect(
      parseSpotConfig({
        MC_SPOT_COMPOSED_ENABLED: 'true',
        MC_SPOT_COMPOSED_CARDS_MAX: '8',
        MC_SPOT_BACKGROUND_MAX_PER_PIECE: '2',
      }),
    ).toMatchObject({ composedEnabled: true, composedCardsMax: 8, backgroundMaxPerPiece: 2 });
    expect(parseSpotConfig({ MC_SPOT_COMPOSED_ENABLED: 'FALSE' }).composedEnabled).toBe(false);
  });

  it.each(['sim', '1', 'talvez'])(
    'flag com valor mal escrito (%s) derruba com o nome da variável',
    (raw) => {
      expect(() => parseSpotConfig({ MC_SPOT_COMPOSED_ENABLED: raw })).toThrow(
        /MC_SPOT_COMPOSED_ENABLED/,
      );
    },
  );

  it.each(['MC_SPOT_COMPOSED_CARDS_MAX', 'MC_SPOT_BACKGROUND_MAX_PER_PIECE'])(
    '%s recusa 0, abc, decimal e negativo e cita a variável',
    (variable) => {
      for (const raw of ['0', 'abc', '1.5', '-3']) {
        expect(() => parseSpotConfig({ [variable]: raw })).toThrow(new RegExp(variable));
      }
      expect(parseSpotConfig({ [variable]: '1' })).toBeDefined();
    },
  );

  it('variável vazia vale como ausente (padrão)', () => {
    expect(
      parseSpotConfig({ MC_SPOT_COMPOSED_CARDS_MAX: '  ', MC_SPOT_COMPOSED_ENABLED: '' }),
    ).toMatchObject({ composedCardsMax: 12, composedEnabled: false });
  });

  it('assertSpotEnv derruba o boot com a flag mal escrita', () => {
    expect(() => assertSpotEnv({ MC_SPOT_COMPOSED_ENABLED: 'sim' })).toThrow(
      /MC_SPOT_COMPOSED_ENABLED/,
    );
    expect(() => assertSpotEnv({ MC_SPOT_BACKGROUND_MAX_PER_PIECE: 'abc' })).toThrow(
      /MC_SPOT_BACKGROUND_MAX_PER_PIECE/,
    );
  });
});
