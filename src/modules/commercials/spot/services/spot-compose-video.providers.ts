import type { Provider } from '@nestjs/common';
import { SpotComposeVideoChecks } from './spot-compose-video-checks';
import { SpotComposeVideoService } from './spot-compose-video.service';
import { SpotComposeVideoWriter } from './spot-compose-video-writer';

/**
 * Os provedores da criação do vídeo do "Compor a peça" (change 62): as recusas que olham o mundo, a gravação e o serviço. Precisam
 * do `CommercialsService` (evento e preflight do render) e do `SpotClipProviderResolver`: ficam fora de `SPOT_COMPOSE_PROVIDERS`, que as suítes e2e das
 * changes 56 a 61 montam sem eles; o `CommercialsModule` espalha as listas. A arte (`SpotComposedArtAssetsService`) e a
 * cobertura (`SpotCharacterCoverageService`) já estão em `SPOT_COMPOSE_PROVIDERS`.
 */
export const SPOT_COMPOSE_VIDEO_PROVIDERS: Provider[] = [
  SpotComposeVideoChecks,
  SpotComposeVideoWriter,
  SpotComposeVideoService,
];
