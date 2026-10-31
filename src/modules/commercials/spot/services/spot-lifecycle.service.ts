import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { assertSpotFormatEnabled, mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { spotEngines } from '../domain/spot-engine-config';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { SpotStatus } from '../domain/spot-state-machine';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';
import { SpotCommandResult } from './spot-prepare.service';
import { enqueueAssembly, invalidState } from './spot-review.service';
import { SpotStateService } from './spot-state.service';
import { SpotViewService } from './spot-view.service';

type RetryTarget = 'compile' | 'clips' | 'assemble';

/**
 * `retry` e `cancel` (design 7.3 rotas 14 e 15). `retry` só em `needs_attention` e só reenfileira o
 * que NÃO foi cobrado: a fala (cache por hash, de graça), tomadas que nunca saíram do estúdio ou a
 * montagem. Execução paga e reprovada nunca é regravada em silêncio; nunca há nova cotação nem
 * novo crédito. `cancel` serve a qualquer estado menos `finalized`; custo já gasto fica no ledger.
 */
@Injectable()
export class SpotLifecycleService {
  private readonly logger = new Logger(SpotLifecycleService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
    private readonly views: SpotViewService,
    private readonly providers: SpotClipProviderResolver,
  ) {}

  async retry(
    userId: string,
    spotId: string,
    expectedRevision: number,
  ): Promise<SpotCommandResult> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    if (version.status !== 'needs_attention')
      throw invalidState(version.status, ['needs_attention']);
    const resettable = await this.resettable(version);
    const target = this.retryTarget(version, resettable);
    if (!target) {
      throw spotErrorToHttp(
        new SpotRuleError(
          'SPOT_RETRY_NOT_AVAILABLE',
          'Esta falha não pode ser repetida sem uma nova gravação. Cancele ou crie um vídeo novo.',
        ),
      );
    }
    await this.dataSource.transaction((manager) =>
      this.requeue(manager, { spot, version, target, resettable, expectedRevision }),
    );
    return this.result(spot);
  }

  /** Falha antes do estúdio: sem roteiro compilado → fala; tomadas não enviadas → clipes; escolhida → montagem. */
  private retryTarget(version: McSpotVersion, resettable: unknown[]): RetryTarget | null {
    if (!version.compiled) return 'compile';
    if (resettable.length > 0) return 'clips';
    return version.chosenCandidateId ? 'assemble' : null;
  }

  /**
   * Tomadas da última rodada que podem sair de novo sem risco de cobrança dupla: `failed`, sem id
   * de job. No fal, submit que pode ter saído (`meta.submitted`) nunca é reenviado; na Hedra o
   * reenvio leva a mesma `Idempotency-Key`.
   */
  private async resettable(
    version: McSpotVersion,
  ): Promise<Array<[McSpotCandidate, McSpotExecution]>> {
    const round = Math.max(0, version.rounds - 1);
    const candidates = await this.dataSource
      .getRepository(McSpotCandidate)
      .findBy({ versionId: version.id, round, status: 'failed' });
    const out: Array<[McSpotCandidate, McSpotExecution]> = [];
    for (const candidate of candidates) {
      if (candidate.providerRequestId || !candidate.executionId) continue;
      const execution = await this.dataSource
        .getRepository(McSpotExecution)
        .findOneBy({ id: candidate.executionId });
      const sent = Boolean((execution?.meta as { submitted?: boolean } | null)?.submitted);
      if (execution && (!sent || spotEngines()[candidate.engineKey].provider === 'hedra')) {
        out.push([candidate, execution]);
      }
    }
    return out;
  }

  private async requeue(
    manager: EntityManager,
    args: {
      spot: McSpot;
      version: McSpotVersion;
      target: RetryTarget;
      resettable: Array<[McSpotCandidate, McSpotExecution]>;
      expectedRevision: number;
    },
  ): Promise<void> {
    const { spot, version, target } = args;
    const to: SpotStatus = { compile: 'compiling', clips: 'generating', assemble: 'assembling' }[
      target
    ] as SpotStatus;
    const moved = await this.state.move(manager, {
      spotId: spot.id,
      versionId: version.id,
      from: 'needs_attention',
      to,
      expectedRevision: args.expectedRevision,
      patch: { failure: null },
    });
    if (!moved) throw invalidState('needs_attention', ['needs_attention']);
    const token = `retry:${spot.revision}`;
    const options = { manager, expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT) };
    if (target === 'assemble') {
      await enqueueAssembly(this.queue, manager, { spotId: spot.id, versionId: version.id }, token);
    } else if (target === 'compile') {
      await this.queue.publish(
        QUEUES.MC_SPOT,
        { kind: 'compile', spotId: spot.id, versionId: version.id },
        { ...options, singletonKey: `spot-compile:${version.id}:${token}` },
      );
    } else {
      await this.requeueClips(manager, args, options, token);
    }
  }

  /** Tomadas voltam a `pending`, a execução ganha uma tentativa nova (linha nova no ledger) e o job sai. */
  private async requeueClips(
    manager: EntityManager,
    args: {
      spot: McSpot;
      version: McSpotVersion;
      resettable: Array<[McSpotCandidate, McSpotExecution]>;
    },
    options: { manager: EntityManager; expireInSeconds: number },
    token: string,
  ): Promise<void> {
    const round = Math.max(0, args.version.rounds - 1);
    for (const [candidate] of args.resettable) {
      await manager.update(
        McSpotCandidate,
        { id: candidate.id },
        { status: 'pending', failure: null },
      );
      await manager.update(McSpotExecution, { id: candidate.executionId as string }, {
        status: 'queued',
        attempt: () => '"attempt" + 1',
        errorCode: null,
        errorMessage: null,
        finishedAt: null,
      } as never);
    }
    await this.queue.publish(
      QUEUES.MC_SPOT,
      { kind: 'clip', spotId: args.spot.id, versionId: args.version.id, round },
      { ...options, singletonKey: `spot-clip:${args.version.id}:${round}:${token}` },
    );
  }

  async cancel(
    userId: string,
    spotId: string,
    expectedRevision: number,
  ): Promise<SpotCommandResult> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    if (version.status === 'canceled') return { view: await this.views.load(spot), replayed: true };
    if (version.status === 'finalized') {
      throw invalidState(version.status, ['todos, menos finalized']);
    }
    const inFlight = await this.inFlight(version);
    await this.dataSource.transaction(async (manager) => {
      const moved = await this.state.move(manager, {
        spotId: spot.id,
        versionId: version.id,
        from: version.status as SpotStatus,
        to: 'canceled',
        expectedRevision,
      });
      if (!moved) throw invalidState(version.status, ['todos, menos finalized']);
    });
    await this.cancelAtProvider(inFlight);
    return this.result(spot);
  }

  private inFlight(version: McSpotVersion): Promise<McSpotCandidate[]> {
    return this.dataSource
      .getRepository(McSpotCandidate)
      .findBy({ versionId: version.id, status: 'generating' });
  }

  /** Melhor esforço: a Hedra não cancela; o fal sim. Falha aqui nunca desfaz o cancelamento. */
  private async cancelAtProvider(candidates: McSpotCandidate[]): Promise<void> {
    for (const candidate of candidates) {
      if (!candidate.providerRequestId) continue;
      try {
        await this.providers
          .resolve(candidate.engineKey)
          .cancel({ requestId: candidate.providerRequestId });
      } catch (err) {
        this.logger.warn(
          `Cancelamento da tomada ${candidate.id} no estúdio falhou: ${(err as Error).message}`,
        );
      }
    }
  }

  private async result(spot: McSpot): Promise<SpotCommandResult> {
    const fresh = await findOwnedSpot(this.dataSource, spot.userId, spot.id);
    return { view: await this.views.load(fresh), replayed: false };
  }
}
