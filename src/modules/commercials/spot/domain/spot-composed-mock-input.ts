import type { SpotClipComposed } from './spot-clip-composed';
import type { MockClipComposed } from './spot-clip-mock-geometry';
import { composedCharacterOf } from './spot-composed-character-of';
import { composedEngineWindow } from './spot-composed-engine-window';
import type { SpotDocument } from './spot-document';

/**
 * O que o clipe falso do modo "Compor a peça" lê do contexto da tomada (change 62, task 1.21): a cor-chave e a razão da
 * imagem que o motor recebeu (a da janela do motor, `composedEngineWindow`, task 1.22). `undefined` nos modos atuais (e num
 * contexto sem o personagem do spot composto), que seguem com o clipe de sempre.
 */
export function composedMockInputOf(
  document: SpotDocument,
  composed: Pick<SpotClipComposed, 'keyColor'> | undefined,
  aspectRatios: string[] | null,
): MockClipComposed | undefined {
  const character = composedCharacterOf(document);
  if (!composed || !character) return undefined;
  return {
    keyColor: composed.keyColor,
    ratio: composedEngineWindow(character.targetAspect, aspectRatios).ratio,
  };
}
