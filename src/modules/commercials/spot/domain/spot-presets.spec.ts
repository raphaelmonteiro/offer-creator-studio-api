import { buildCandidate, buildRoundCandidates } from './spot-round';
import {
  buildPresetPrompt,
  candidateSeed,
  describeBackground,
  presetVariantIndex,
  presetVariantLabel,
  sideOppositeRegion,
} from './spot-presets';
import { defaultSpotEngines } from './spot-engines';

describe('presets e variantes', () => {
  it('rodadas seguidas variam a primeira tomada; a segunda fica meia volta adiante', () => {
    expect([0, 1, 2, 3, 4, 5].map((round) => presetVariantIndex(round, 0))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect([0, 1].map((i) => presetVariantIndex(0, i))).toEqual([0, 3]);
    expect([0, 1].map((i) => presetVariantIndex(4, i))).toEqual([4, 1]);
    expect(presetVariantLabel('aponta', 3)).toBe('aponta/v3');
  });

  it('prompt em inglês curto com a moldura do bake-off, sem texto na imagem', () => {
    const prompt = buildPresetPrompt({
      preset: 'aponta',
      subject: 'A 3D animated young woman',
      background: 'blue gradient',
      side: 'right',
      variantIndex: 1,
    });
    expect(prompt).toContain('points with one hand toward the right side');
    expect(prompt).toContain('One continuous take, fixed camera.');
    expect(prompt).toContain('Keep the plain blue gradient background unchanged.');
    expect(prompt).toContain('No text, no letters, no logos anywhere.');
    expect(prompt.length).toBeLessThan(700);
  });

  it('a primeira tomada e a automática têm prompts diferentes em todos os presets', () => {
    for (const preset of ['apresenta', 'aponta', 'comemora'] as const) {
      const [a, b] = [0, 1].map((idx) =>
        buildPresetPrompt({
          preset,
          subject: 'x',
          background: 'plain',
          side: 'left',
          variantIndex: presetVariantIndex(0, idx),
        }),
      );
      expect(a).not.toBe(b);
    }
  });

  it('seed é determinística e difere entre tomadas e rodadas', () => {
    expect(candidateSeed('v', 0, 0)).toBe(candidateSeed('v', 0, 0));
    expect(candidateSeed('v', 0, 0)).not.toBe(candidateSeed('v', 0, 1));
    expect(candidateSeed('v', 0, 0)).not.toBe(candidateSeed('v', 1, 0));
  });

  it('fundo e lado oposto', () => {
    expect(describeBackground([250, 250, 250])).toBe('white');
    expect(describeBackground([20, 60, 200])).toBe('blue gradient');
    expect(describeBackground([120, 90, 40])).toBe('plain');
    expect(sideOppositeRegion({ x: 0, w: 0.45 })).toBe('right');
    expect(sideOppositeRegion({ x: 0.55, w: 0.45 })).toBe('left');
  });
});

describe('buildRoundCandidates', () => {
  const plan = (key: 'hedra_c3' | 'omnihuman_v2') => ({
    engine: defaultSpotEngines()[key],
    resolution: key === 'hedra_c3' ? '720p' : null,
    aspectRatio: '3:4',
  });

  it('uma tomada por rodada; a segunda (buildCandidate) muda só a variante na Hedra (sem seed)', () => {
    const args = {
      versionId: 'v',
      round: 1,
      preset: 'apresenta' as const,
      plan: plan('hedra_c3'),
    };
    const takes = buildRoundCandidates(args);
    expect(takes).toHaveLength(1);
    const [a] = takes;
    const b = buildCandidate(args, 1);
    expect([a.idx, b.idx]).toEqual([0, 1]);
    expect([a.variant, b.variant]).toEqual(['apresenta/v1', 'apresenta/v4']);
    expect(b.seed).toBeNull();
    expect(a.seed).toBeNull();
    expect(a).toMatchObject({ engineKey: 'hedra_c3', resolution: '720p', round: 1 });
  });
});
