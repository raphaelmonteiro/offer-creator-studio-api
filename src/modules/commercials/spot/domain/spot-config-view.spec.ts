import { SpotConfigView, spotConfigView } from './spot-config-view';

describe('spotConfigView (GET config)', () => {
  it('null quando spot não está em MC_FORMATS', () => {
    expect(spotConfigView({})).toBeNull();
    expect(spotConfigView({ MC_FORMATS: 'talking_art' })).toBeNull();
  });

  it('premium indisponível por padrão; com a flag, premium com quadro cheio', () => {
    const off = spotConfigView({ MC_FORMATS: 'spot' });
    expect(off?.tiers).toEqual([
      { id: 'economico', available: true, modes: ['over_art'] },
      { id: 'premium', available: false, modes: ['over_art', 'full_frame'] },
    ]);
    expect(off).toMatchObject({
      durationS: { min: 15, max: 30 },
      offers: { min: 1, max: 6 },
      maxGenerateAnother: 5,
      candidatesPerRound: 1,
      prepareEstimateCredits: 1,
      regionLimits: { minSide: 0.18, maxSide: 0.65 },
    });
    expect(
      spotConfigView({ MC_FORMATS: 'spot', MC_SPOT_PREMIUM_ENABLED: 'true' })?.tiers[1].available,
    ).toBe(true);
  });

  it('generatedArt: formatos, limites e disponibilidade do renderizador', () => {
    const expected = {
      formats: ['4:5', '9:16'],
      defaultFormat: '4:5',
      nameMax: 60,
      unitMax: 20,
    };
    expect(spotConfigView({ MC_FORMATS: 'spot' })?.generatedArt).toEqual({
      available: false,
      ...expected,
    });
    expect(spotConfigView({ MC_FORMATS: 'spot' }, true)?.generatedArt).toEqual({
      available: true,
      ...expected,
    });
  });

  it('não vaza US$', () => {
    expect(JSON.stringify(spotConfigView({ MC_FORMATS: 'spot' }))).not.toMatch(/usd|ceiling/i);
  });
});

describe('spotConfigView: bloco spot.composed (modo "Compor a peça", change 56)', () => {
  const ON = { MC_FORMATS: 'spot', MC_SPOT_COMPOSED_ENABLED: 'true' };

  it('valores do artefato com as variáveis novas ausentes', () => {
    expect(spotConfigView(ON)?.composed).toMatchObject({
      formats: [
        { id: '9:16', label: '9:16 · Story', width: 1080, height: 1920 },
        { id: '4:5', label: '4:5 · Feed', width: 1080, height: 1350 },
      ],
      defaultFormat: '9:16',
      cardsMax: 12,
      spokenMax: 6,
      aiBackgroundsMax: 15,
      aiBackgroundUnitUsd: 0.13,
      logoMinWidthPct: 20,
      characterMinHeightPct: 18,
    });
  });

  it('tamanhos P, M e G e limites de texto', () => {
    const composed = spotConfigView(ON)?.composed;
    expect(composed?.textSizePct).toEqual({
      slogan: { P: 4.0, M: 5.0, G: 6.5 },
      headerText: { P: 4.0, M: 5.0, G: 6.5 },
      address: { P: 3.0, M: 3.8, G: 4.9 },
      phone: { P: 3.0, M: 3.8, G: 4.9 },
      footerText: { P: 3.0, M: 3.8, G: 4.9 },
      validity: { P: 2.7, M: 3.4, G: 4.4 },
    });
    expect(composed?.textMax).toEqual({
      title: 120,
      slogan: 60,
      text: 60,
      address: 80,
      phone: 20,
      validity: 60,
      cardName: 60,
      cardUnit: 20,
      cardBadge: 16,
      opening: 450,
      closing: 450,
      aiPrompt: 300,
    });
    expect(composed?.freeTextsMax).toBe(3);
  });

  it('as variáveis mudam cardsMax, aiBackgroundsMax e spokenMax', () => {
    expect(
      spotConfigView({
        ...ON,
        MC_SPOT_COMPOSED_CARDS_MAX: '8',
        MC_SPOT_BACKGROUND_MAX_PER_PIECE: '2',
        MC_SPOT_OFFERS_MAX: '5',
      })?.composed,
    ).toMatchObject({ cardsMax: 8, aiBackgroundsMax: 2, spokenMax: 5 });
  });

  it('variável de limite inválida derruba, citando a variável', () => {
    expect(() => spotConfigView({ ...ON, MC_SPOT_COMPOSED_CARDS_MAX: '0' })).toThrow(
      /MC_SPOT_COMPOSED_CARDS_MAX/,
    );
    expect(() => spotConfigView({ ...ON, MC_SPOT_BACKGROUND_MAX_PER_PIECE: 'abc' })).toThrow(
      /MC_SPOT_BACKGROUND_MAX_PER_PIECE/,
    );
  });

  it('sem o modo a chave não existe e a resposta é a de antes da change', () => {
    const before = {
      durationS: { min: 15, max: 30 },
      offers: { min: 1, max: 6 },
      presets: ['apresenta', 'aponta', 'comemora'],
      maxGenerateAnother: 5,
      candidatesPerRound: 1,
      tiers: [
        { id: 'economico', available: true, modes: ['over_art'] },
        { id: 'premium', available: false, modes: ['over_art', 'full_frame'] },
      ],
      regionLimits: { minSide: 0.18, maxSide: 0.65 },
      prepareEstimateCredits: 1,
      generatedArt: {
        available: false,
        formats: ['4:5', '9:16'],
        defaultFormat: '4:5',
        nameMax: 60,
        unitMax: 20,
      },
    };
    for (const env of [
      { MC_FORMATS: 'spot' },
      { MC_FORMATS: 'spot', MC_SPOT_COMPOSED_ENABLED: 'false' },
    ]) {
      const view = spotConfigView(env);
      expect(view).toStrictEqual(before);
      expect(Object.keys(view as object)).not.toContain('composed');
    }
  });

  it('a flag ligada não muda nenhum outro bloco da resposta', () => {
    const { composed, ...rest } = spotConfigView(ON) as SpotConfigView;
    expect(composed).toBeDefined();
    expect(rest).toStrictEqual(spotConfigView({ MC_FORMATS: 'spot' }));
  });

  it('flag ligada sem spot em MC_FORMATS: a resposta continua null', () => {
    expect(
      spotConfigView({ MC_FORMATS: 'talking_art', MC_SPOT_COMPOSED_ENABLED: 'true' }),
    ).toBeNull();
  });

  it('Modos atuais sem US$: no bloco novo só aiBackgroundUnitUsd traz US$', () => {
    const { aiBackgroundUnitUsd, ...others } = spotConfigView(ON)?.composed as NonNullable<
      SpotConfigView['composed']
    >;
    expect(aiBackgroundUnitUsd).toBe(0.13);
    expect(JSON.stringify(others)).not.toMatch(/usd|ceiling/i);
    expect(JSON.stringify(spotConfigView(ON)?.tiers)).not.toMatch(/usd|ceiling/i);
  });

  it('aiBackgroundUnitUsd ausente vale 0.13 e a variável o muda (0.2 e 0)', () => {
    expect(spotConfigView(ON)?.composed?.aiBackgroundUnitUsd).toBe(0.13);
    expect(
      spotConfigView({ ...ON, MC_SPOT_BACKGROUND_ESTIMATE_USD: '0.2' })?.composed
        ?.aiBackgroundUnitUsd,
    ).toBe(0.2);
    expect(
      spotConfigView({ ...ON, MC_SPOT_BACKGROUND_ESTIMATE_USD: '0' })?.composed
        ?.aiBackgroundUnitUsd,
    ).toBe(0);
  });

  it('com a flag do modo desligada o bloco some, com ou sem a variável do fundo', () => {
    for (const extra of [{}, { MC_SPOT_BACKGROUND_ESTIMATE_USD: '0.5' }]) {
      const view = spotConfigView({ MC_FORMATS: 'spot', ...extra }) as SpotConfigView;
      expect(view.composed).toBeUndefined();
      expect(JSON.stringify(view)).not.toMatch(/aiBackgroundUnitUsd/);
    }
  });

  it('variável de estimativa mal escrita derruba a leitura da configuração', () => {
    expect(() => spotConfigView({ ...ON, MC_SPOT_BACKGROUND_ESTIMATE_USD: 'abc' })).toThrow(
      /MC_SPOT_BACKGROUND_ESTIMATE_USD/,
    );
  });
});
