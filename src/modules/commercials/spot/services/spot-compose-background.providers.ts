import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OpenAiImageService } from '../../../ai/openai-image.service';
import { SpotBackgroundProcessor } from '../processors/spot-background.processor';
import { SPOT_BACKGROUND_IMAGE_PROVIDER } from './spot-background-image-provider';
import { spotBackgroundImageProviderFactory } from './spot-background-image-provider.factory';
import { SpotBackgroundLedgerService } from './spot-background-ledger.service';
import { SpotBackgroundListService } from './spot-background-list.service';
import { SpotBackgroundRequestService } from './spot-background-request.service';
import { SpotLogoColorsService } from './spot-logo-colors.service';

/**
 * Os provedores do fundo por IA do "Compor a peça" (change 58) que precisam da fila, do ledger e do provedor de imagem
 * (o `OpenAiImageService` do `AiModule`): o pedido, a lista, as cores do logo, o processor da fila e o ledger do fundo, mais o
 * provedor de imagem do token `SPOT_BACKGROUND_IMAGE_PROVIDER`. Ficam fora de `SPOT_COMPOSE_PROVIDERS`, que a suíte e2e da
 * 56 monta sem a fila, o ledger nem o `AiModule`; o `CommercialsModule` espalha as duas listas. O que o ponto de
 * extensão da 56 usa (a conferência da referência e a pasta apagada com o rascunho) fica em `SPOT_COMPOSE_PROVIDERS`.
 */
export const SPOT_COMPOSE_BACKGROUND_PROVIDERS: Provider[] = [
  {
    provide: SPOT_BACKGROUND_IMAGE_PROVIDER,
    inject: [ConfigService, OpenAiImageService],
    useFactory: spotBackgroundImageProviderFactory,
  },
  SpotBackgroundRequestService,
  SpotBackgroundListService,
  SpotLogoColorsService,
  SpotBackgroundProcessor,
  SpotBackgroundLedgerService,
];
