import { ConfigService } from '@nestjs/config';
import { OpenAiImageService } from '../../../ai/openai-image.service';
import { MockSceneImageProvider } from '../../../template-scenes/providers/mock-scene-image.provider';
import { createSceneImageProvider } from '../../../template-scenes/providers/scene-image-provider.factory';
import { SceneImageProvider } from '../../../template-scenes/providers/scene-image-provider';
import { parseBackgroundProvider, SpotBackgroundProviderKind } from '../domain/spot-engine-config';

/**
 * Provedor do fundo por IA (D-14): `mock` devolve o mock do Template Pro sem ler `TEMPLATE_SCENE_IMAGE_PROVIDER` (o
 * padrão nunca gasta); `scene` entrega o que `createSceneImageProvider` escolhe por essa variável, com a chave, o
 * modelo e a qualidade do Template Pro. Importa só os arquivos de `template-scenes/providers/`, nunca o módulo dele.
 */
export function createSpotBackgroundImageProvider(
  kind: SpotBackgroundProviderKind,
  config: ConfigService,
  images: OpenAiImageService,
): SceneImageProvider {
  return kind === 'scene'
    ? createSceneImageProvider(config, images)
    : new MockSceneImageProvider(config);
}

/**
 * O `kind` que o módulo passa à fábrica. Com `MC_ENABLED` diferente de `true` o módulo não valida nada (`assertSpotEnv`
 * não roda), então o valor mal escrito não pode derrubar a montagem do Nest: vale o mock, que não gasta. Com o módulo
 * ligado, valor mal escrito derruba o boot, citando os aceitos.
 */
export function spotBackgroundProviderKind(
  env: NodeJS.ProcessEnv = process.env,
): SpotBackgroundProviderKind {
  return env.MC_ENABLED === 'true' ? parseBackgroundProvider(env) : 'mock';
}

/** Provider do Nest do token `SPOT_BACKGROUND_IMAGE_PROVIDER`. */
export const spotBackgroundImageProviderFactory = (
  config: ConfigService,
  images: OpenAiImageService,
): SceneImageProvider =>
  createSpotBackgroundImageProvider(spotBackgroundProviderKind(), config, images);
