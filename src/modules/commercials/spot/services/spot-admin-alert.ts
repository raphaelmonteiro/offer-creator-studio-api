import { EntityManager } from 'typeorm';
import { MC_EVENTS_CHANNEL } from '../../../../shared/events/animation-events.service';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { CommercialsService } from '../../commercials.service';
import { McSpot } from '../entities/mc-spot.entity';

/**
 * `admin_alert` de falta de saldo/chave, UM por spot (design C6): a coluna `adminAlertedAt` é
 * gravada por UPDATE condicional (só vence quem a encontra nula), então falhas paralelas não
 * duplicam. Devolve a linha de log `ADMIN_ALERT` (o chamador loga depois do commit) ou `null`.
 */
export async function recordSpotAdminAlertOnce(
  manager: EntityManager,
  deps: { commercials: CommercialsService; transitions: TaskTransitionService },
  spot: Pick<McSpot, 'id' | 'userId'>,
  alert: { code: string; message: string },
): Promise<string | null> {
  const result = await manager
    .createQueryBuilder()
    .update(McSpot)
    .set({ adminAlertedAt: new Date() })
    .where('id = :id AND "adminAlertedAt" IS NULL', { id: spot.id })
    .execute();
  if ((result.affected ?? 0) !== 1) return null;
  const message = alert.message.slice(0, 300);
  await deps.commercials.appendEvent(manager, {
    userId: spot.userId,
    refKind: 'spot',
    refId: spot.id,
    kind: 'admin_alert',
    detail: { errorCode: alert.code, message },
  });
  await deps.transitions.notify(
    manager,
    spot.userId,
    { kind: 'mc_admin_alert', spotId: spot.id },
    MC_EVENTS_CHANNEL,
  );
  return `ADMIN_ALERT spot=${spot.id} code=${alert.code}: ${message}`;
}
