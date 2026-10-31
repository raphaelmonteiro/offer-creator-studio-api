import { isSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { parseSpotConfig, spotEngines } from './spot-engine-config';
import { SPOT_GENERATE_ANOTHER_MAX } from './spot-limits';
import { SPOT_CANDIDATES_PER_ROUND } from './spot-planner';
import { SPOT_PRESETS } from './spot-document';
import { SPOT_REGION_LIMITS } from './spot-region';

export interface SpotConfigView {
  durationS: { min: number; max: number };
  offers: { min: number; max: number };
  presets: readonly string[];
  maxGenerateAnother: number;
  candidatesPerRound: number;
  tiers: Array<{
    id: 'economico' | 'premium';
    available: boolean;
    modes: Array<'over_art' | 'full_frame'>;
  }>;
  regionLimits: { minSide: number; maxSide: number };
  /** Preparar o roteiro (TTS + conferência) custa até isto, em créditos. */
  prepareEstimateCredits: number;
}

/**
 * Bloco `spot` de `GET config` (design 7.1): `null` quando o token `spot` não está em `MC_FORMATS`.
 * O premium só aparece disponível com `MC_SPOT_PREMIUM_ENABLED`; `full_frame` só onde o motor
 * tem `fundoPreservado`. Nenhum US$ sai daqui.
 */
export function spotConfigView(env: NodeJS.ProcessEnv = process.env): SpotConfigView | null {
  if (!isSpotFormatEnabled(env)) return null;
  const config = parseSpotConfig(env);
  const engines = spotEngines(env);
  return {
    durationS: { min: config.audioMinS, max: config.audioMaxS },
    offers: { min: 1, max: config.offersMax },
    presets: SPOT_PRESETS,
    maxGenerateAnother: SPOT_GENERATE_ANOTHER_MAX,
    candidatesPerRound: SPOT_CANDIDATES_PER_ROUND,
    tiers: [
      {
        id: 'economico',
        available: true,
        modes: engines.hedra_c3.fundoPreservado ? ['over_art', 'full_frame'] : ['over_art'],
      },
      {
        id: 'premium',
        available: engines.omnihuman_v2.enabled,
        modes: engines.omnihuman_v2.fundoPreservado ? ['over_art', 'full_frame'] : ['over_art'],
      },
    ],
    regionLimits: { ...SPOT_REGION_LIMITS },
    prepareEstimateCredits: 1,
  };
}
