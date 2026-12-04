import type { SpotComposedConfig } from './spot-compose-config';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composedSpeechLines } from './spot-compose-speech';
import type { SpotComposeSpeechEstimate } from './spot-compose-speech-of';
import type { SpotComposeVideoUnavailableReason } from './spot-compose-video-of';
import type { SpotConfig } from './spot-engine-config';
import {
  checkTierCeiling,
  planSpotEngine,
  SPOT_CANDIDATES_PER_ROUND,
  SpotPlanError,
} from './spot-planner';
import { roundCostOfPlan, speechCostUsd, sttCostUsd } from './spot-quote';
import type { SpotTier } from '../entities/mc-spot.entity';

/** A conta do vídeo antes de existir vídeo (D-2): o número, a duração, os motivos e o teto. */
export interface SpotComposeVideoCost {
  /** US$ para cima no centavo; `null` quando `reason` diz por quê. */
  estimateUsd: number | null;
  /** `speech.estimatedS` arredondado; `null` sem oferta falada visível. */
  durationS: number | null;
  /** US$ dos clipes das 2 tomadas, a base do teto de hoje; `null` sem estimativa. */
  clipsUsd: number | null;
  /** A estimativa passa do teto da qualidade pela mesma conta de `checkTierCeiling` (clipes + inspeção). */
  overCeiling: boolean;
  reason: SpotComposeVideoUnavailableReason | null;
}

export interface SpotComposeVideoCostInput {
  tier: SpotTier;
  config: SpotComposedConfig;
  document: SpotComposeDescriptor;
  speech: SpotComposeSpeechEstimate;
}

/** Quantas tomadas a estimativa conta: as da rodada de hoje. */
export const COMPOSE_VIDEO_TAKES = SPOT_CANDIDATES_PER_ROUND;

const NOTHING = { estimateUsd: null, clipsUsd: null, overCeiling: false } as const;

const usd6 = (value: number) => Math.round(value * 1e6) / 1e6;
const ceilCent = (usd: number) => Math.ceil(usd6(usd) * 100 - 1e-9) / 100;

/** As tarifas de hoje com os limites e o teto da configuração do modo (que são os que a resposta mostra). */
function engineConfigOf(config: SpotComposedConfig): SpotConfig {
  return {
    ...config.engineConfig,
    audioMinS: config.durationS.min,
    audioMaxS: config.durationS.max,
    tierCeilingUsd: config.tierCeilingUsd,
  };
}

/**
 * A conta da cotação de hoje para o rascunho (D-2, P-105; pura): motor da qualidade pelo planejador, 2 tomadas e a
 * inspeção de `roundCost`, TTS de todas as letras faladas (`composedSpeechLines`), conferência da duração inteira.
 * Sem oferta falada visível, com a fala fora de `minS` a `maxS` (os limites valem) ou com a qualidade indisponível
 * não há número. O motor é o do kit de mascote: a origem do kit não chega ao rascunho (PV-1).
 */
export function composeVideoCostOf(input: SpotComposeVideoCostInput): SpotComposeVideoCost {
  const { tier, config, document, speech } = input;
  const lines = composedSpeechLines(document);
  if (!lines.some((line) => line.kind === 'offer')) {
    return { ...NOTHING, durationS: null, reason: 'no_spoken_offer' };
  }
  const durationS = Math.round(speech.estimatedS);
  if (speech.estimatedS < speech.minS || speech.estimatedS > speech.maxS) {
    return { ...NOTHING, durationS, reason: 'duration_out_of_range' };
  }
  const engineConfig = engineConfigOf(config);
  const audioMs = durationS * 1000;
  try {
    const plan = planSpotEngine({
      tier,
      origin: 'mascot',
      mode: 'over_art',
      audioMs,
      engines: config.engines,
      config: engineConfig,
    });
    const round = roundCostOfPlan(plan, engineConfig);
    const letters = lines.reduce((sum, line) => sum + line.text.length, 0);
    const total =
      round.clipsUsd +
      round.visionUsd +
      speechCostUsd(letters, engineConfig) +
      sttCostUsd(audioMs, engineConfig);
    return {
      estimateUsd: ceilCent(total),
      durationS,
      clipsUsd: round.clipsUsd,
      overCeiling:
        checkTierCeiling({ tier, clipsUsd: round.clipsUsd, config: engineConfig }) !== null,
      reason: null,
    };
  } catch (error) {
    if (!(error instanceof SpotPlanError)) throw error;
    return { ...NOTHING, durationS, reason: planErrorReason(error) };
  }
}

function planErrorReason(error: SpotPlanError): SpotComposeVideoUnavailableReason {
  if (error.code === 'SPOT_TIER_UNAVAILABLE') return 'tier_unavailable';
  if (error.code === 'SPOT_DURATION_OUT_OF_RANGE') return 'duration_out_of_range';
  throw error;
}
