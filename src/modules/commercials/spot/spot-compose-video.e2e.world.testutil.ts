import { Provider, Type } from '@nestjs/common';
import { CreditsService } from '../../../shared/credits/credits.service';
import { MediaAssetsService } from '../../../shared/media-assets/media-assets.service';
import { AnimationQueueService } from '../../../shared/queue/animation-queue.service';
import { SystemSettingsService } from '../../../shared/settings/system-settings.service';
import { TaskTransitionService } from '../../../shared/state/task-transition.service';
import { ProductsService } from '../../products/products.service';
import { CommercialsService } from '../commercials.service';
import { McEnabledGuard } from '../mc-enabled.guard';
import { SpotClipProviderResolver } from './services/spot-clip-provider.resolver';
import { SpotComposeVideoChecks } from './services/spot-compose-video-checks';
import { SpotComposeVideoService } from './services/spot-compose-video.service';
import { SpotComposeVideoWriter } from './services/spot-compose-video-writer';
import { SpotComposedOfferService } from './services/spot-composed-offer.service';
import { SpotConfirmService } from './services/spot-confirm.service';
import { SpotCoverageDetectService } from './services/spot-coverage-detect.service';
import { SpotDraftService } from './services/spot-draft.service';
import { SpotLedgerService } from './services/spot-ledger.service';
import { SpotLifecycleService } from './services/spot-lifecycle.service';
import { SpotOperationsService } from './services/spot-operations.service';
import { SpotPieceArtService } from './services/spot-piece-art.service';
import { SpotPrepareService } from './services/spot-prepare.service';
import { SpotQuoteService } from './services/spot-quote.service';
import { SpotReviewService } from './services/spot-review.service';
import { SPOT_COMPOSE_PROVIDERS } from './services/spot-compose.providers';
import { SpotRoundOpener } from './services/spot-round-opener';
import { SpotSpeechOperationService } from './services/spot-speech-operation.service';
import { SpotStateService } from './services/spot-state.service';
import { SpotViewService } from './services/spot-view.service';
import { SpotService } from './services/spot.service';
import { SpotComposeVideoController } from './spot-compose-video.controller';
import { SpotComposeController } from './spot-compose.controller';
import { SpotComposedArtController } from './spot-composed-art.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';
import { SpotController } from './spot.controller';

/** As flags do modo novo sobre o motor `mock` (nenhuma chamada paga); a fila e o provedor de clipe são simulados abaixo. */
export const SPOT_VIDEO_E2E_FLAGS = {
  MC_ENABLED: 'true',
  MC_FORMATS: 'spot',
  MC_SPOT_COMPOSED_ENABLED: 'true',
  MC_PIPELINE_PROVIDER: 'mock',
};

/** Rotas do modo: rascunho, criação do vídeo, arte recapturada e as operações do spot de hoje. */
export const SPOT_VIDEO_E2E_CONTROLLERS: Type<unknown>[] = [
  SpotComposeController,
  SpotComposeVideoController,
  SpotComposedArtController,
  SpotController,
];

/** Só o que as rotas testadas não usam; qualquer chamada a eles é falha do teste. */
const unused = (token: Type<unknown>): Provider => ({ provide: token, useValue: {} });

/**
 * Os serviços reais do caminho (criação, cotação, confirmação, estado, `animation_assets`, SQL do banco de e2e) com a fila
 * (`AnimationQueueService.publish`), o provedor de clipe e as configurações do worker simulados: nada chega a pg-boss nem a
 * fornecedor. `CommercialsService` é o real, só com as dependências de que a trilha de auditoria não precisa vazias.
 */
export const SPOT_VIDEO_E2E_PROVIDERS: Provider[] = [
  ...SPOT_COMPOSE_PROVIDERS,
  McEnabledGuard,
  SpotComposedEnabledGuard,
  SpotComposeVideoService,
  SpotComposeVideoChecks,
  SpotComposeVideoWriter,
  SpotQuoteService,
  SpotConfirmService,
  SpotComposedOfferService,
  SpotOperationsService,
  SpotSpeechOperationService,
  SpotStateService,
  SpotRoundOpener,
  SpotViewService,
  SpotLedgerService,
  CommercialsService,
  TaskTransitionService,
  { provide: AnimationQueueService, useValue: { publish: async () => 'job' } },
  { provide: SystemSettingsService, useValue: { getFresh: async () => null } },
  { provide: SpotClipProviderResolver, useValue: { resolve: () => ({}) } },
  ...[
    CreditsService,
    MediaAssetsService,
    ProductsService,
    SpotPieceArtService,
    SpotService,
    SpotPrepareService,
    SpotDraftService,
    SpotReviewService,
    SpotLifecycleService,
    SpotCoverageDetectService,
  ].map(unused),
];
