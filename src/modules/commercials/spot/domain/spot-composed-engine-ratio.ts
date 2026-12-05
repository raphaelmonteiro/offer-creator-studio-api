import type { SpotComposedCharacter } from './spot-composed-character';
import { ratioOfLabel } from './spot-model-facing';
import { nearestAspectRatio } from './spot-planner';

/**
 * A razão da imagem que o motor recebe no modo "Compor a peça" (change 61, D-17): a aceita mais próxima do retângulo do
 * personagem (`label`, a que vai ao motor), ou a do próprio retângulo quando o motor não tem o campo (`label` nulo).
 */
export function composedEngineRatio(
  character: Pick<SpotComposedCharacter, 'targetAspect'>,
  aspectRatios: string[] | null,
): { label: string | null; ratio: number } {
  const label =
    aspectRatios && aspectRatios.length > 0
      ? nearestAspectRatio(character.targetAspect, aspectRatios)
      : null;
  return { label, ratio: label ? ratioOfLabel(label) : character.targetAspect };
}
