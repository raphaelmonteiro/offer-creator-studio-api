import { spotConfigView } from './spot-config-view';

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
      maxGenerateAnother: 2,
      candidatesPerRound: 2,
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
