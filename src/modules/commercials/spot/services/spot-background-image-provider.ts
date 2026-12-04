/**
 * Token do provedor de imagem do fundo do modo "Compor a peça" (change 58, D-14). Vale um `SceneImageProvider` do
 * Template Pro (`mock` ou `openai`), escolhido por `MC_SPOT_BACKGROUND_PROVIDER` em
 * `spot-background-image-provider.factory.ts`: o spot tem token próprio e nunca usa o `SCENE_IMAGE_PROVIDER`.
 */
export const SPOT_BACKGROUND_IMAGE_PROVIDER = 'SPOT_BACKGROUND_IMAGE_PROVIDER';
