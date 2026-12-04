import { EntityManager, LessThan } from 'typeorm';
import { SPOT_BACKGROUND_EXPIRE_MS } from '../domain/spot-background-status';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';

/**
 * Expiração preguiçosa (D-21): a geração `generating` há mais de 5 min do rascunho vira `failed` com `JOB_EXPIRED`.
 * Roda na leitura da lista e no pedido de um fundo novo, sem rotina no worker; o processor só fecha a linha que ainda
 * está `generating`, então a resposta que chega depois não a reabre. `now` é injetado para o teste controlar o relógio.
 */
export async function expireStaleBackgrounds(
  manager: EntityManager,
  draftId: string,
  now: Date = new Date(),
): Promise<void> {
  await manager.update(
    McSpotComposeBackground,
    {
      draftId,
      status: 'generating',
      createdAt: LessThan(new Date(now.getTime() - SPOT_BACKGROUND_EXPIRE_MS)),
    },
    { status: 'failed', failureCode: 'JOB_EXPIRED', finishedAt: now },
  );
}
