import type { SpotComposedConfig } from './spot-compose-config';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import type { SpotComposeSpeechEstimate } from './spot-compose-speech-of';
import { COMPOSE_VIDEO_TAKES, composeVideoCostOf } from './spot-compose-video-cost';
import type { SpotTier } from '../entities/mc-spot.entity';

/** Por que a estimativa do vídeo não existe. */
export type SpotComposeVideoUnavailableReason =
  | 'no_spoken_offer'
  | 'duration_out_of_range'
  | 'tier_unavailable';

/** A estimativa do vídeo nas respostas do rascunho (D-33 da 56; a conta é da 62, D-2 e D-11). */
export interface SpotComposeVideoEstimate {
  estimateUsd: number | null;
  durationS: number | null;
  takes: number | null;
  ceilingUsd: number;
  unavailableReason: SpotComposeVideoUnavailableReason | null;
}

/** O que a função lê: a qualidade, a configuração, o descritor e o `speech` já montado (a duração da 60). */
export interface SpotComposeVideoInput {
  tier: SpotTier;
  config: SpotComposedConfig;
  document: SpotComposeDescriptor;
  speech: SpotComposeSpeechEstimate;
}

/**
 * O ponto único do `video` das respostas (D-33), chamado só pelo montador de `spot-compose-draft-view.ts`, depois de
 * `composeSpeechOf`. A conta é a da cotação de hoje (`composeVideoCostOf`); sem número, `estimateUsd` e `takes` são
 * `null` e `unavailableReason` diz por quê. O teto não corta a estimativa: ela sai e a pendência
 * `SPOT_TIER_CEILING_EXCEEDED` (lista de regras) avisa.
 */
export function composeVideoOf(input: SpotComposeVideoInput): SpotComposeVideoEstimate {
  const cost = composeVideoCostOf(input);
  return {
    estimateUsd: cost.estimateUsd,
    durationS: cost.durationS,
    takes: cost.estimateUsd === null ? null : COMPOSE_VIDEO_TAKES,
    ceilingUsd: input.config.tierCeilingUsd[input.tier],
    unavailableReason: cost.reason,
  };
}
