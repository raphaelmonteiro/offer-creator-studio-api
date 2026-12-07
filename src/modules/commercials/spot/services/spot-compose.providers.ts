import type { Provider } from '@nestjs/common';
import { McStorageService } from '../../services/mc-storage.service';
import { SpotBackgroundAfterDelete } from './spot-background-after-delete';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import { SpotCharacterCutoutService } from './spot-character-cutout.service';
import { SpotComposeBackgroundRefCheck } from './spot-compose-background-ref.check';
import { SpotComposeCharacterContextLoader } from './spot-compose-character-context.loader';
import { SpotComposeClientContextLoader } from './spot-compose-client-context.loader';
import { SpotComposeClientRefCheck } from './spot-compose-client-ref.check';
import { SpotComposeDraftSaveService } from './spot-compose-draft-save.service';
import { SpotComposeDraftDuplicateService } from './spot-compose-draft-duplicate.service';
import { SpotComposeDraftService } from './spot-compose-draft.service';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { SpotComposeGalleryContextLoader } from './spot-compose-gallery-context.loader';
import { SpotComposeGalleryRefCheck } from './spot-compose-gallery-ref.check';
import { SpotComposeKitRefCheck } from './spot-compose-kit-ref.check';
import { SpotComposedArtAssetsService } from './spot-composed-art-assets.service';
import { SpotComposedArtUploadService } from './spot-composed-art-upload.service';
import {
  SPOT_COMPOSE_CONTEXT_LOADERS,
  SPOT_COMPOSE_DRAFT_AFTER_DELETE,
  SPOT_COMPOSE_REFERENCE_CHECKS,
} from './spot-compose-tokens';

/**
 * Os provedores do modo "Compor a peça" e os três tokens de extensão (D-24). Cada token é uma lista, e a ordem da lista é
 * a ordem de execução: as changes 58 a 61 acrescentam o provedor delas à classe e ao `inject` do token que usam.
 * A 56 não registra nenhum "depois de apagar"; a 58 registra a remoção da pasta de imagens dos fundos gerados.
 * `McStorageService` e `SpotBackgroundFilesService` entram aqui porque a conferência da referência e o "depois de apagar" da 58 os
 * usam e a suíte e2e da 56 monta esta lista sozinha; o `CommercialsModule` não os repete (PV-12).
 * `SpotCharacterCutoutService` entra aqui porque o carregador do personagem da 61 o usa, e as suítes e2e do modo montam esta lista
 * sozinhas; o `McStorageService` é uma linha só para a 58 e a 61.
 * `SpotComposedArtAssetsService` (62) usa os dois e grava a arte da criação do vídeo.
 * `SpotComposedArtUploadService` (62, D-19) só precisa da avaliação e dessa arte: confere e grava a arte recapturada do preço.
 */
export const SPOT_COMPOSE_PROVIDERS: Provider[] = [
  McStorageService,
  SpotBackgroundFilesService,
  SpotCharacterCutoutService,
  SpotComposeClientContextLoader,
  SpotComposeCharacterContextLoader,
  SpotComposeGalleryContextLoader,
  SpotComposeGalleryRefCheck,
  SpotComposeClientRefCheck,
  SpotComposeKitRefCheck,
  SpotComposeBackgroundRefCheck,
  {
    provide: SPOT_COMPOSE_CONTEXT_LOADERS,
    useFactory: (
      client: SpotComposeClientContextLoader,
      character: SpotComposeCharacterContextLoader,
      gallery: SpotComposeGalleryContextLoader,
    ) => [client, character, gallery],
    inject: [
      SpotComposeClientContextLoader,
      SpotComposeCharacterContextLoader,
      SpotComposeGalleryContextLoader,
    ],
  },
  {
    provide: SPOT_COMPOSE_REFERENCE_CHECKS,
    useFactory: (
      gallery: SpotComposeGalleryRefCheck,
      client: SpotComposeClientRefCheck,
      kit: SpotComposeKitRefCheck,
      background: SpotComposeBackgroundRefCheck,
    ) => [gallery, client, kit, background],
    inject: [
      SpotComposeGalleryRefCheck,
      SpotComposeClientRefCheck,
      SpotComposeKitRefCheck,
      SpotComposeBackgroundRefCheck,
    ],
  },
  SpotBackgroundAfterDelete,
  {
    provide: SPOT_COMPOSE_DRAFT_AFTER_DELETE,
    useFactory: (background: SpotBackgroundAfterDelete) => [background],
    inject: [SpotBackgroundAfterDelete],
  },
  SpotComposeEvaluationService,
  SpotComposeDraftService,
  SpotComposeDraftSaveService,
  SpotComposeDraftDuplicateService,
  SpotComposedArtAssetsService,
  SpotComposedArtUploadService,
];
