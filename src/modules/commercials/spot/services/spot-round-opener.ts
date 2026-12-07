import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { EntityManager } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { SpotDocument } from '../domain/spot-document';
import { roundCost } from '../domain/spot-quote';
import { buildCandidate, buildRoundCandidates, RoundCandidateSpec } from '../domain/spot-round';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';

export interface OpenRoundArgs {
  spotId: string;
  versionId: string;
  compileHash: string | null;
  document: SpotDocument;
  quoteId: string;
  roundNumber: number;
  round: ReturnType<typeof roundCost>;
}

export interface OpenRetakeArgs extends OpenRoundArgs {
  /** Os arquivos já enviados e a leitura da entrada da primeira tomada: a segunda não os refaz. */
  reuse: Record<string, unknown>;
  /** Créditos cobrados por esta tomada, devolvidos se ela for recusada antes de gastar. */
  credits: number;
}

/**
 * Abre uma rodada de clipes: candidatos `pending`, uma execução `clip` por candidato e o job do
 * worker em `mc.spot`, tudo na transação de quem chama (`confirm` da produção, a produção
 * automática das versões N+1 e a segunda tomada automática).
 */
@Injectable()
export class SpotRoundOpener {
  constructor(private readonly queue: AnimationQueueService) {}

  async open(manager: EntityManager, args: OpenRoundArgs): Promise<void> {
    const specs = buildRoundCandidates({
      versionId: args.versionId,
      round: args.roundNumber,
      preset: args.document.plan.preset,
      plan: args.round.plan,
    });
    for (const spec of specs) await this.openCandidate(manager, args, { spec, meta: {} });
    await this.publish(manager, args, `spot-clip:${args.versionId}:${args.roundNumber}`);
  }

  /** A segunda tomada da rodada (`idx` 1), quando a primeira teve alerta. */
  async openRetake(manager: EntityManager, args: OpenRetakeArgs): Promise<void> {
    const spec = buildCandidate(
      {
        versionId: args.versionId,
        round: args.roundNumber,
        preset: args.document.plan.preset,
        plan: args.round.plan,
      },
      1,
    );
    const meta = { ...args.reuse, retakeCredits: args.credits };
    await this.openCandidate(manager, args, { spec, meta });
    await this.publish(manager, args, `spot-clip:${args.versionId}:${args.roundNumber}:retake`);
  }

  private async publish(
    manager: EntityManager,
    args: OpenRoundArgs,
    singletonKey: string,
  ): Promise<void> {
    await this.queue.publish(
      QUEUES.MC_SPOT,
      {
        kind: 'clip',
        spotId: args.spotId,
        versionId: args.versionId,
        round: args.roundNumber,
      },
      { manager, expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT), singletonKey },
    );
  }

  private async openCandidate(
    manager: EntityManager,
    args: OpenRoundArgs,
    take: { spec: RoundCandidateSpec; meta: Record<string, unknown> },
  ): Promise<void> {
    const { spec } = take;
    const { variantIndex, ...columns } = spec;
    const inputHash = createHash('sha256')
      .update(`${args.compileHash ?? ''}:${args.roundNumber}:${spec.idx}:${spec.variant}`)
      .digest('hex');
    const execution = await manager.save(
      manager.create(McSpotExecution, {
        spotId: args.spotId,
        versionId: args.versionId,
        kind: 'clip',
        round: args.roundNumber,
        inputHash,
        status: 'queued',
        meta: { ...take.meta, quoteId: args.quoteId, variantIndex },
      }),
    );
    const candidate = await manager.save(
      manager.create(McSpotCandidate, {
        ...columns,
        spotId: args.spotId,
        versionId: args.versionId,
        executionId: execution.id,
      }),
    );
    await manager.update(McSpotExecution, { id: execution.id }, { candidateId: candidate.id });
  }
}
