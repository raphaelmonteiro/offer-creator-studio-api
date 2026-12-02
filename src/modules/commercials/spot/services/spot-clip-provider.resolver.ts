import { Injectable } from '@nestjs/common';
import { SpotClipProvider } from '../domain/spot-clip-provider';
import { SpotEngineKey } from '../domain/spot-engines';
import { SpotPlanError } from '../domain/spot-planner';
import { SpotEngineMock } from './spot-engine-mock';
import { SpotHedraAdapter } from './spot-hedra.adapter';
import { SpotOmniHumanAdapter } from './spot-omnihuman.adapter';

const isMock = () => (process.env.MC_PIPELINE_PROVIDER || 'mock') === 'mock';

/**
 * Escolhe o motor de clipe do spot: provedor falso (`MC_PIPELINE_PROVIDER=mock`, o padrão em
 * dev/teste, sem rede e sem custo) ou o adapter real. O H3 Max não tem adapter nesta fase: ligar
 * a flag não o torna disponível (`SPOT_TIER_UNAVAILABLE`), nunca cai em silêncio para a Hedra.
 */
@Injectable()
export class SpotClipProviderResolver {
  private readonly mocks = new Map<SpotEngineKey, SpotEngineMock>();

  constructor(
    private readonly hedra: SpotHedraAdapter,
    private readonly omnihuman: SpotOmniHumanAdapter,
  ) {}

  resolve(key: SpotEngineKey): SpotClipProvider {
    if (key === 'h3_max') {
      throw new SpotPlanError(
        'SPOT_TIER_UNAVAILABLE',
        'Este tipo de personagem ainda não tem motor disponível. Use o econômico padrão.',
        { engine: key },
      );
    }
    if (isMock()) {
      if (!this.mocks.has(key)) this.mocks.set(key, new SpotEngineMock(key));
      return this.mocks.get(key) as SpotEngineMock;
    }
    return key === 'omnihuman_v2' ? this.omnihuman : this.hedra;
  }
}
