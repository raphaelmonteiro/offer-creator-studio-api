import type { Provider } from '@nestjs/common';
import { McStorageService } from '../../services/mc-storage.service';
import { SpotCharacterCutoutService } from './spot-character-cutout.service';
import { SpotCharacterCoverageService } from './spot-character-coverage.service';
import { SpotComposeCharacterContextLoader } from './spot-compose-character-context.loader';
import { SpotComposeClientContextLoader } from './spot-compose-client-context.loader';
import { SpotComposeClientRefCheck } from './spot-compose-client-ref.check';
import { SpotComposeDraftSaveService } from './spot-compose-draft-save.service';
import { SpotComposeDraftService } from './spot-compose-draft.service';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { SpotComposeGalleryRefCheck } from './spot-compose-gallery-ref.check';
import { SpotComposeKitRefCheck } from './spot-compose-kit-ref.check';
import {
  SPOT_COMPOSE_CONTEXT_LOADERS,
  SPOT_COMPOSE_DRAFT_AFTER_DELETE,
  SPOT_COMPOSE_REFERENCE_CHECKS,
} from './spot-compose-tokens';

/**
 * Os provedores do modo "Compor a peça" e os três tokens de extensão (D-24). Cada token é uma lista, e a ordem da lista é
 * a ordem de execução: as changes 58 a 61 acrescentam o provedor delas à classe e ao `inject` do token que usam.
 * A 56 não registra nenhum "depois de apagar" (a 58 registra a remoção da pasta de imagens).
 * `McStorageService` e `SpotCharacterCutoutService` entram aqui porque o carregador do personagem da 61 os usa e as suítes
 * e2e do modo montam esta lista sozinhas; o `CommercialsModule` não os repete (como a 58 fez com o `McStorageService`).
 */
export const SPOT_COMPOSE_PROVIDERS: Provider[] = [
  McStorageService,
  SpotCharacterCutoutService,
  SpotComposeClientContextLoader,
  SpotComposeCharacterContextLoader,
  SpotCharacterCoverageService,
  SpotComposeGalleryRefCheck,
  SpotComposeClientRefCheck,
  SpotComposeKitRefCheck,
  {
    provide: SPOT_COMPOSE_CONTEXT_LOADERS,
    useFactory: (
      client: SpotComposeClientContextLoader,
      character: SpotComposeCharacterContextLoader,
    ) => [client, character],
    inject: [SpotComposeClientContextLoader, SpotComposeCharacterContextLoader],
  },
  {
    provide: SPOT_COMPOSE_REFERENCE_CHECKS,
    useFactory: (
      gallery: SpotComposeGalleryRefCheck,
      client: SpotComposeClientRefCheck,
      kit: SpotComposeKitRefCheck,
    ) => [gallery, client, kit],
    inject: [SpotComposeGalleryRefCheck, SpotComposeClientRefCheck, SpotComposeKitRefCheck],
  },
  { provide: SPOT_COMPOSE_DRAFT_AFTER_DELETE, useValue: [] },
  SpotComposeEvaluationService,
  SpotComposeDraftService,
  SpotComposeDraftSaveService,
];
