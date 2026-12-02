import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import {
  mcExpireForQueue,
  MC_FIRST_POLL_DELAY_S,
  mcPollBackoffS,
} from '../../domain/mc-pipeline.config';

/** Re-enfileira o poll da rodada com atraso crescente (o job anterior já terminou). */
export async function scheduleNextClipPoll(
  queue: AnimationQueueService,
  job: { spotId: string; versionId: string; round: number; poll?: number },
): Promise<void> {
  const next = (job.poll ?? 0) + 1;
  await queue.publish(
    QUEUES.MC_SPOT,
    { kind: 'clip', spotId: job.spotId, versionId: job.versionId, round: job.round, poll: next },
    {
      startAfterSeconds: next === 1 ? MC_FIRST_POLL_DELAY_S : mcPollBackoffS(next - 1),
      singletonKey: `spot-clip:${job.versionId}:${job.round}:p${next}`,
      expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
    },
  );
}
