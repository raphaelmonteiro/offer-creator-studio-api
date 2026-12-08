import type { SpotComposeClientCardDto } from '../dto/spot-compose-client-card.dto';
import { composeInvalid } from './spot-compose-errors';
import { SPOT_COMPOSE_CLIENT_CARD_SNAPSHOT_MAX_BYTES } from './spot-compose-limits';

/**
 * O teto do `snapshot` da cópia do card do cliente (change 64, D-10): no máximo 65 536 bytes de JSON em UTF-8, contados
 * sobre o `snapshot` inteiro como chegou. Acima disso é 400 `SPOT_COMPOSE_DOCUMENT_INVALID`, com `details.path` no
 * `snapshot`. Sem cópia (`clientCard` ausente), não há o que conferir.
 */
export function assertClientCardSnapshot(
  clientCard: SpotComposeClientCardDto | undefined,
  path: string,
): void {
  if (!clientCard) return;
  const bytes = Buffer.byteLength(JSON.stringify(clientCard.snapshot), 'utf8');
  if (bytes > SPOT_COMPOSE_CLIENT_CARD_SNAPSHOT_MAX_BYTES) {
    composeInvalid(
      `${path}.snapshot`,
      `O card do cliente é grande demais para o vídeo (${bytes} bytes; o teto é ${SPOT_COMPOSE_CLIENT_CARD_SNAPSHOT_MAX_BYTES}).`,
    );
  }
}
