import type { SpotComposedConfig } from './spot-compose-config';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/** A duração da fala nas respostas do rascunho: `estimatedS` é `null` até a conta existir (change 60); `minS` e `maxS` são `spot.durationS`. */
export interface SpotComposeSpeechEstimate {
  estimatedS: number | null;
  minS: number;
  maxS: number;
}

/**
 * O ponto único do `speech` das respostas (D-27, D-32): o montador de `spot-compose-draft-view.ts` chama só esta função.
 * A change 60 troca o corpo pela conta de `estimatedS` a partir do descritor, sem mexer nas rotas nem no serviço; por
 * isso o descritor já entra na assinatura, embora a 56 não o leia.
 */
export function composeSpeechOf(
  _descriptor: SpotComposeDescriptor,
  config: SpotComposedConfig,
): SpotComposeSpeechEstimate {
  return { estimatedS: null, minS: config.durationS.min, maxS: config.durationS.max };
}
