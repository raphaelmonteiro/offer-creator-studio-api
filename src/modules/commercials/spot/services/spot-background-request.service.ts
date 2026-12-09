import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  AnimationQueueService,
  QUEUE_NOT_READY_MESSAGE,
  QUEUES,
} from '../../../../shared/queue/animation-queue.service';
import { mcExpireForQueue } from '../../domain/mc-pipeline.config';
import {
  backgroundAttemptsLimit,
  backgroundBusy,
  backgroundLimitReached,
  backgroundParentInvalid,
  backgroundPromptRefused,
} from '../domain/spot-background-errors';
import { backgroundBlock, type SpotBackgroundBlock } from '../domain/spot-background-limits';
import { refuseBackgroundPrompt } from '../domain/spot-background-prompt-refusal';
import type { SpotBackgroundRequest } from '../domain/spot-background-request';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import { draftConvertedError } from '../domain/spot-compose-draft-converted';
import { spotErrorToHttp } from '../domain/spot-errors';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { expireStaleBackgrounds } from './spot-background-expiry';
import { spotComposeDraftNotFound } from './spot-compose-draft.service';

/** O pedido aceito (`replayed: false`, 202) ou a geração que a mesma `requestKey` já criou (`replayed: true`, 200). */
export interface SpotBackgroundRequested {
  background: McSpotComposeBackground;
  replayed: boolean;
}

/** A recusa HTTP de uma condição que bloqueia o pedido (409 ou 422), na forma do contrato. */
function blockToHttp(block: SpotBackgroundBlock): Error {
  if (block.kind === 'busy') return backgroundBusy(block.generatingId);
  if (block.kind === 'limit') return backgroundLimitReached(block.max, block.count);
  return backgroundAttemptsLimit(block.max, block.attempts);
}

/**
 * `POST …/drafts/:id/backgrounds` (change 58, D-8 a D-10): tudo numa transação com `FOR UPDATE` no rascunho do dono, na
 * ordem do contrato (dono 404, mesma chave 200, convertido 422, descrição 422, expira a presa, em andamento 409, limite
 * 422, teto de tentativas 422), e só então grava a geração `generating` e publica o job na mesma transação. Nenhuma
 * recusa chama o provedor nem abre linha no ledger: o provedor só é chamado pelo processor, depois do commit.
 */
@Injectable()
export class SpotBackgroundRequestService {
  private readonly logger = new Logger(SpotBackgroundRequestService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly queue: AnimationQueueService,
  ) {}

  async request(
    owner: { userId: string; draftId: string },
    request: SpotBackgroundRequest,
    config: SpotComposedConfig,
    now: Date = new Date(),
  ): Promise<SpotBackgroundRequested> {
    try {
      return await this.dataSource.transaction((manager) =>
        this.requestIn(manager, { ...owner, request, config, now }),
      );
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }

  private async requestIn(
    manager: EntityManager,
    input: {
      userId: string;
      draftId: string;
      request: SpotBackgroundRequest;
      config: SpotComposedConfig;
      now: Date;
    },
  ): Promise<SpotBackgroundRequested> {
    const { userId, draftId, request, config, now } = input;
    const draft = await manager.getRepository(McSpotComposeDraft).findOne({
      where: { id: draftId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!draft) throw spotComposeDraftNotFound();
    const repo = manager.getRepository(McSpotComposeBackground);
    const same = await repo.findOneBy({ draftId, requestKey: request.requestKey });
    if (same) return { background: same, replayed: true };
    if (draft.spotId) throw draftConvertedError(draft.spotId);
    await this.checkSubject(manager, draftId, request);
    await expireStaleBackgrounds(manager, draftId, now);
    const attempts = await repo.find({ where: { draftId }, select: { id: true, status: true } });
    const block = backgroundBlock(attempts, config.aiBackgroundsMax);
    if (block) throw blockToHttp(block);
    const background = await repo.save(
      repo.create({
        userId,
        draftId,
        requestKey: request.requestKey,
        format: request.format,
        prompt: request.prompt,
        parentId: request.parentId ?? null,
        status: 'generating',
        createdAt: now,
      }),
    );
    await this.publish(manager, background.id);
    return { background, replayed: false };
  }

  /**
   * O fundo do zero passa pela recusa da descrição. No ajuste ela não vale ("tire as pessoas" é um pedido legítimo; as
   * regras do que a IA não desenha vão no pedido ao provedor), mas o fundo de origem tem de ser um pronto desta peça no
   * mesmo formato.
   */
  private async checkSubject(
    manager: EntityManager,
    draftId: string,
    request: SpotBackgroundRequest,
  ): Promise<void> {
    if (!request.parentId) {
      const refusal = refuseBackgroundPrompt(request.prompt);
      if (refusal) throw backgroundPromptRefused(refusal);
      return;
    }
    const parent = await manager
      .getRepository(McSpotComposeBackground)
      .findOneBy({ id: request.parentId, draftId, status: 'ready', format: request.format });
    if (!parent) throw backgroundParentInvalid();
  }

  /**
   * O job entra na transação do pedido (`retryLimit: 0`: a chamada paga nunca é repetida pela fila). Com a fila fora do
   * ar (nenhuma flag que a liga está ativa) a geração fica `generating` e expira em 5 min, sem nada pago (D-21); qualquer
   * outro erro da fila desfaz o pedido.
   */
  private async publish(manager: EntityManager, backgroundId: string): Promise<void> {
    try {
      await this.queue.publish(
        QUEUES.MC_SPOT_BACKGROUND,
        { backgroundId },
        {
          manager,
          retryLimit: 0,
          expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT_BACKGROUND),
        },
      );
    } catch (err) {
      if ((err as Error).message !== QUEUE_NOT_READY_MESSAGE) throw err;
      this.logger.warn(`Fila do fundo fora do ar: a geração ${backgroundId} vai expirar sem rodar`);
    }
  }
}
