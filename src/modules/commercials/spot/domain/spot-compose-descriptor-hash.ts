import { computeContentHash } from '../../domain/input-hash';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * O sha-256 do descritor (D-15): o JSON canônico (chaves em ordem alfabética em todos os níveis, sem `undefined`) do
 * descritor salvo, em hexadecimal minúsculo. A tela calcula o mesmo hash do descritor que a captura leu e a criação do
 * vídeo o refaz sobre o descritor salvo: se for outro, a peça mudou depois da captura (422 `SPOT_COMPOSE_DESCRIPTOR_CHANGED`).
 */
export function composeDescriptorHash(descriptor: SpotComposeDescriptor): string {
  return computeContentHash(descriptor as unknown as Record<string, unknown>);
}
