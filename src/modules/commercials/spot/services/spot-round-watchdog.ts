import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { QUEUES, AnimationQueueService } from '../../../../shared/queue/animation-queue.service';
import { TransientProviderError } from '../../../../shared/providers/provider-errors';
import { mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { SpotClipService } from './spot-clip.service';

/** Versão `generating` sem atividade e sem job vivo há mais que isto é considerada órfã. */
export const SPOT_ORPHAN_MIN_AGE_MS = 5 * 60_000;

interface OrphanVersion {
  id: string;
  spotId: string;
  rounds: number;
}

/**
 * Rede de segurança da rodada de clipes (QA B2): se o job morreu (worker caiu, retries do pg-boss
 * queimados), a versão nunca fica `generating` para sempre. Tomada já no estúdio volta a ser
 * acompanhada (um poll novo); sem nenhuma, a rodada fecha com `provider_transient`.
 */
@Injectable()
export class SpotRoundWatchdog {
  private readonly logger = new Logger(SpotRoundWatchdog.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly queue: AnimationQueueService,
    private readonly clips: SpotClipService,
  ) {}

  async recover(): Promise<number> {
    const cutoff = new Date(Date.now() - SPOT_ORPHAN_MIN_AGE_MS).toISOString();
    const orphans = (await this.dataSource.query(
      `SELECT v."id", v."spotId", v."rounds" FROM mc_spot_versions v
        WHERE v."status" = 'generating'
          AND NOT EXISTS (
                SELECT 1 FROM pgboss.job j
                 WHERE j.state IN ('created', 'retry', 'active') AND j.data->>'versionId' = v."id"::text)
          AND COALESCE((SELECT MAX(GREATEST(e."queuedAt", e."startedAt", e."finishedAt"))
                          FROM mc_spot_executions e WHERE e."versionId" = v."id"), v."createdAt") < $1
        LIMIT 20`,
      [cutoff],
    )) as OrphanVersion[];
    for (const orphan of orphans) {
      // R59: uma versão que não se recupera não derruba o ciclo das demais
      try {
        await this.recoverOne(orphan);
      } catch (err) {
        this.logger.warn(
          `watchdog: versão ${orphan.id} não recuperada (${(err as Error).message})`,
        );
      }
    }
    return orphans.length;
  }

  private async recoverOne(version: OrphanVersion): Promise<void> {
    const job = {
      spotId: version.spotId,
      versionId: version.id,
      round: Math.max(0, version.rounds - 1),
    };
    const generating = await this.dataSource
      .getRepository(McSpotCandidate)
      .countBy({ versionId: version.id, round: job.round, status: 'generating' });
    this.logger.warn(`watchdog: versão ${version.id} em generating sem job vivo`);
    if (generating === 0) {
      await this.clips.abortRound(job, new TransientProviderError('rodada sem job vivo'));
      return;
    }
    await this.queue.publish(
      QUEUES.MC_SPOT,
      { kind: 'clip', ...job, poll: 1 },
      {
        singletonKey: `spot-clip:${version.id}:${job.round}:wd${Math.floor(Date.now() / 60_000)}`,
        expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
      },
    );
  }
}
