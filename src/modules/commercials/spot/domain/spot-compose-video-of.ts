import type { SpotComposedConfig } from './spot-compose-config';
import type { SpotTier } from '../entities/mc-spot.entity';

/** Por que a estimativa do vídeo não existe (a conta e os motivos chegam com a change 62). */
export type SpotComposeVideoUnavailableReason =
  | 'no_spoken_offer'
  | 'duration_out_of_range'
  | 'tier_unavailable';

/** A estimativa do vídeo nas respostas do rascunho (D-33): só `ceilingUsd` tem valor na 56. */
export interface SpotComposeVideoEstimate {
  estimateUsd: number | null;
  durationS: number | null;
  takes: number | null;
  ceilingUsd: number;
  unavailableReason: SpotComposeVideoUnavailableReason | null;
}

/** Só o que a função lê na 56; a 62 acrescenta `document` e `speech` aqui e na chamada única do montador. */
export interface SpotComposeVideoInput {
  tier: SpotTier;
  config: SpotComposedConfig;
}

/**
 * O ponto único do `video` das respostas (D-33), chamado só pelo montador de `spot-compose-draft-view.ts`, depois de
 * `composeSpeechOf`. Na 56 a conta não existe: `ceilingUsd` é o teto de hoje da qualidade e o resto é `null`.
 */
export function composeVideoOf(input: SpotComposeVideoInput): SpotComposeVideoEstimate {
  return {
    estimateUsd: null,
    durationS: null,
    takes: null,
    ceilingUsd: input.config.tierCeilingUsd[input.tier],
    unavailableReason: null,
  };
}
