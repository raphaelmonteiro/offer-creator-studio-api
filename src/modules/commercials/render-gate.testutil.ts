import { DataSource } from 'typeorm';
import { CreditsService } from '../../shared/credits/credits.service';
import { MediaAssetsService } from '../../shared/media-assets/media-assets.service';
import { AnimationQueueService } from '../../shared/queue/animation-queue.service';
import { SystemSettingsService } from '../../shared/settings/system-settings.service';
import { WorkerHeartbeat } from '../../shared/settings/worker-heartbeat.service';
import { TaskTransitionService } from '../../shared/state/task-transition.service';
import { CommercialsService } from './commercials.service';

/**
 * O `CommercialsService` REAL lendo `heartbeat` do `system_settings` simulado: o gate de render dos
 * quatro serviços do spot (criação, vídeo composto, preparação e confirmação) com a regra de
 * verdade, em vez do `assertRenderAvailable` sempre verde dos specs deles.
 */
export function realCommercialsReading(heartbeat: WorkerHeartbeat | null): CommercialsService {
  const settings = { get: jest.fn(), getFresh: jest.fn().mockResolvedValue(heartbeat) };
  return new CommercialsService(
    {} as DataSource,
    {} as TaskTransitionService,
    {} as AnimationQueueService,
    settings as unknown as SystemSettingsService,
    {} as CreditsService,
    {} as MediaAssetsService,
  );
}
