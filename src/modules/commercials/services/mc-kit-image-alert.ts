import { DataSource } from 'typeorm';
import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
} from '../../../shared/providers/provider-errors';
import { CommercialsService } from '../commercials.service';
import { characterImageVendor } from '../domain/mc-character-image';

/** `quota` ou `provider_auth` do fornecedor da imagem; qualquer outro erro não alerta. */
export function kitImageAlertCode(err: unknown): string | null {
  if (!(err instanceof TerminalProviderError)) return null;
  return err.code === PROVIDER_QUOTA_CODE || err.code === PROVIDER_AUTH_CODE ? err.code : null;
}

/**
 * `admin_alert` de falta de saldo/chave na geração de imagem do personagem (design 13): UM por
 * rodada do kit (referências ou candidatos), como a vista mestre faz por rodada da Bíblia. O
 * `roundId` identifica a rodada; a chamada repetida na mesma rodada não grava de novo. Devolve a
 * linha `ADMIN_ALERT` para o chamador logar, ou `null` quando já havia alerta da rodada.
 */
export async function recordKitImageAlertOnce(
  deps: { dataSource: DataSource; commercials: CommercialsService },
  kit: { id: string; userId: string },
  alert: { roundId: string; errorCode: string; scope: 'references' | 'candidates' },
): Promise<string | null> {
  const provider = characterImageVendor();
  return deps.dataSource.transaction(async (manager) => {
    await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`kit-alert:${kit.id}`]);
    const existing = (await manager.query(
      `SELECT 1 FROM "mc_events" WHERE "refKind" = 'kit' AND "refId" = $1 AND "kind" = 'admin_alert'
          AND "detail"->>'roundId' = $2 LIMIT 1`,
      [kit.id, alert.roundId],
    )) as unknown[];
    if (existing.length > 0) return null;
    await deps.commercials.appendEvent(manager, {
      userId: kit.userId,
      refKind: 'kit',
      refId: kit.id,
      kind: 'admin_alert',
      detail: { roundId: alert.roundId, errorCode: alert.errorCode, provider, scope: alert.scope },
    });
    return `ADMIN_ALERT ${alert.errorCode} kit=${kit.id} ${alert.scope} rodada=${alert.roundId} provedor=${provider}`;
  });
}
