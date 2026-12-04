/** Modelo e qualidade que o Template Pro usa por padrão (`scene-turn-support.ts`): o fundo do spot os reaproveita (D-14). */
const DEFAULT_MODEL = 'gpt-image-2.6-sunburst';
const DEFAULT_QUALITY = 'high';

/**
 * O modelo e a qualidade do pedido de imagem do fundo: `TEMPLATE_SCENE_IMAGE_MODEL` e `TEMPLATE_SCENE_IMAGE_QUALITY`,
 * sem variável nova do spot. Os padrões repetem os de `SceneTurnSupport` porque os arquivos de `template-scenes/` não
 * mudam nesta change (PV-6 do `design.md`).
 */
export function backgroundImageSettings(env: NodeJS.ProcessEnv = process.env): {
  model: string;
  quality: string;
} {
  return {
    model: env.TEMPLATE_SCENE_IMAGE_MODEL ?? DEFAULT_MODEL,
    quality: env.TEMPLATE_SCENE_IMAGE_QUALITY ?? DEFAULT_QUALITY,
  };
}
