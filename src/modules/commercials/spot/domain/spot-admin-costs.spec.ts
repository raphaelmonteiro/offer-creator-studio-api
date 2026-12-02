import { aggregateSpotCosts, splitCost, SpotCostRow } from './spot-admin-costs';

const row = (over: Partial<SpotCostRow>): SpotCostRow => ({
  spotId: 's1',
  title: 'Spot',
  userId: 'u1',
  tier: 'economico',
  versionId: 'v1',
  kind: 'clip',
  provider: 'hedra',
  model: 'hedra-character-3',
  result: 'ok',
  providerRequestId: 'job',
  estimatedUsd: '0.9',
  actualUsd: '0.907143',
  costSource: 'provider_reported',
  estimate: false,
  billableUnits: null,
  candidateId: 'c1',
  ...over,
});

describe('custo do spot para o admin', () => {
  it('cobrado = Hedra com `cost`; estimado = fal, TTS/STT/visão e linhas ainda pendentes', () => {
    expect(splitCost({ estimate: false, actualUsd: 0.9, estimatedUsd: 0.8 })).toEqual({
      charged: 0.9,
      estimated: 0,
    });
    expect(splitCost({ estimate: true, actualUsd: null, estimatedUsd: 0.5 })).toEqual({
      charged: 0,
      estimated: 0.5,
    });
  });

  it('separa cobrado de estimado por spot, versão, chamada e fornecedor; acumulado soma as versões', () => {
    const report = aggregateSpotCosts(
      [
        row({}),
        row({ candidateId: 'c2', actualUsd: '0.642858' }),
        row({
          kind: 'tts',
          provider: 'elevenlabs',
          estimate: true,
          actualUsd: '0.01',
          costSource: 'tariff',
          candidateId: null,
        }),
        row({
          versionId: 'v2',
          provider: 'fal',
          estimate: true,
          actualUsd: '1.5',
          costSource: 'billable_units',
          billableUnits: '14.2',
        }),
      ],
      [
        { id: 'v1', spotId: 's1', version: 1, ownCredits: 19, rounds: 1 },
        { id: 'v2', spotId: 's1', version: 2, ownCredits: 19, rounds: 1 },
      ],
    );
    expect(report.totals).toEqual({
      chargedUsd: 1.550001,
      estimatedUsd: 1.51,
      calls: 4,
      spots: 1,
    });
    const [spot] = report.bySpot;
    expect(
      spot.byVersion.map((v) => [v.version, v.ownUsd, v.accumulatedUsd, v.ownCredits]),
    ).toEqual([
      [1, 1.560001, 1.560001, 19],
      [2, 1.5, 3.060001, 19],
    ]);
    expect(spot.byVersion[0].calls).toHaveLength(3);
    expect(report.byProvider.find((p) => p.provider === 'hedra')).toMatchObject({
      chargedUsd: 1.550001,
    });
    expect(report.byProvider.find((p) => p.provider === 'fal')).toMatchObject({
      estimatedUsd: 1.5,
    });
  });
});
