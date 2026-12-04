import type { SpotComposedConfig } from './spot-compose-config';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { estimateComposedSpeechS } from './spot-compose-speech-estimate';

/** A duração da fala nas respostas do rascunho: `estimatedS` é a conta de `estimateComposedSpeechS` (0 sem fala); `minS` e `maxS` são `spot.durationS`. */
export interface SpotComposeSpeechEstimate {
  estimatedS: number;
  minS: number;
  maxS: number;
}

/**
 * O ponto único do `speech` das respostas (D-27, D-32): o montador de `spot-compose-draft-view.ts` chama só esta função.
 * Desde a change 60 `estimatedS` é a duração estimada da fala do descritor (a 56 devolvia `null`), sem mexer nas
 * rotas nem no serviço.
 */
export function composeSpeechOf(
  descriptor: SpotComposeDescriptor,
  config: SpotComposedConfig,
): SpotComposeSpeechEstimate {
  return {
    estimatedS: estimateComposedSpeechS(descriptor),
    minS: config.durationS.min,
    maxS: config.durationS.max,
  };
}
