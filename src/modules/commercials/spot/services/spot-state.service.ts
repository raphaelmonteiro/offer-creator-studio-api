import { ConflictException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { MC_EVENTS_CHANNEL } from '../../../../shared/events/animation-events.service';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { CommercialsService } from '../../commercials.service';
import { canSpotTransition, SpotStatus } from '../domain/spot-state-machine';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';

export interface SpotMove {
  spotId: string;
  versionId: string;
  from: SpotStatus;
  to: SpotStatus;
  /** Campos da versão gravados na MESMA transição (compiled, failure...). */
  patch?: Partial<McSpotVersion>;
  /** CAS do comando de API: revisão que o cliente leu (409 se mudou). */
  expectedRevision?: number;
}

/**
 * Única porta de mudança de estado da versão do spot (design 5): valida a matriz, faz CAS no
 * banco (`UPDATE ... WHERE status = :from`), espelha o estado em `mc_spots` (+ revisão), grava o
 * evento de auditoria e o `pg_notify` do SSE na mesma transação. Evento duplicado vira no-op
 * (`false`); comando de API com revisão velha vira 409 `REVISION_CONFLICT` sem efeito.
 */
@Injectable()
export class SpotStateService {
  constructor(
    private readonly transitions: TaskTransitionService,
    private readonly commercials: CommercialsService,
  ) {}

  /** @returns true se ESTA chamada venceu a transição. */
  async move(manager: EntityManager, move: SpotMove): Promise<boolean> {
    if (!canSpotTransition(move.from, move.to)) {
      throw new Error(`Transição de spot inválida: ${move.from} → ${move.to}`);
    }
    const spot = await manager.findOneByOrFail(McSpot, { id: move.spotId });
    if (move.expectedRevision != null && spot.revision !== move.expectedRevision) {
      throw new ConflictException({
        code: 'REVISION_CONFLICT',
        message: 'O vídeo foi alterado em outra aba. Recarregue e tente de novo.',
        details: { currentRevision: spot.revision },
      });
    }
    const won = await this.transitions.casTransition(
      manager,
      McSpotVersion,
      move.versionId,
      move.from,
      move.to,
      (move.patch ?? {}) as Record<string, unknown>,
    );
    if (!won) return false;
    const version = await manager.findOneByOrFail(McSpotVersion, { id: move.versionId });
    if (spot.currentVersionId === version.id) {
      await manager.update(McSpot, { id: spot.id }, {
        status: move.to,
        revision: () => '"revision" + 1',
      } as never);
    }
    await this.commercials.appendEvent(manager, {
      userId: spot.userId,
      refKind: 'spot',
      refId: spot.id,
      kind: 'transition',
      fromStatus: move.from,
      toStatus: move.to,
      detail: { version: version.version },
    });
    await this.transitions.notify(
      manager,
      spot.userId,
      { kind: 'mc_spot', spotId: spot.id, version: version.version, status: move.to },
      MC_EVENTS_CHANNEL,
    );
    return true;
  }
}
