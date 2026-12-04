import type { SpotComposedConfig } from './spot-compose-config';
import { composeSpeechOf } from './spot-compose-speech-of';
import { composeVideoCostOf } from './spot-compose-video-cost';
import type { SpotDocument } from './spot-document';

/**
 * A estimativa guardada no spot composto (`art.composed.estimate.usd`) refeita para a qualidade do documento (D-26, a troca
 * de `tier` do `PATCH draft`): a mesma conta do rascunho (`composeVideoCostOf`) com o descritor congelado, a fala estimada
 * desse descritor (`composeSpeechOf`) e a configuração de agora. `estimate.durationS` não muda, e sem número na conta
 * (sem oferta falada, fala fora dos limites, qualidade indisponível) a estimativa fica como estava. Outros modos: o
 * documento volta como veio.
 */
export function withComposedEstimateOfTier(
  document: SpotDocument,
  config: SpotComposedConfig,
): SpotDocument {
  if (document.art.kind !== 'composed' || !document.art.composed) return document;
  const { composed } = document.art;
  const { estimateUsd } = composeVideoCostOf({
    tier: document.tier,
    config,
    document: composed.descriptor,
    speech: composeSpeechOf(composed.descriptor, config),
  });
  if (estimateUsd === null) return document;
  const estimate = { ...composed.estimate, usd: estimateUsd };
  return { ...document, art: { ...document.art, composed: { ...composed, estimate } } };
}
