import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposedCharacter } from './spot-composed-character';
import type { SpotDocument } from './spot-document';

/**
 * O personagem do spot composto como o motor o pede (change 62, task 1.9; contrato da 61, D-17): o enquadramento e a linha
 * do corte do bloco do personagem e a proporção do retângulo dele NA PEÇA em px (largura / altura). `undefined` nos outros
 * modos, que seguem com a entrada de hoje. Um spot composto sem o bloco do personagem não existe (a criação o exige): erro.
 */
export function composedCharacterOf(document: SpotDocument): SpotComposedCharacter | undefined {
  if (document.art.kind !== 'composed') return undefined;
  const descriptor = document.art.composed?.descriptor;
  const [block] = descriptor ? composeBlocksOf(descriptor, 'character') : [];
  if (!block) throw new Error('Spot composto sem o bloco do personagem no descritor');
  const { widthPx, heightPx } = document.art;
  return {
    framing: block.framing,
    cutRatio: block.cut.ratio,
    targetAspect: (block.rect.w * widthPx) / (block.rect.h * heightPx),
  };
}
