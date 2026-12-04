import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';
import type { SpotClipComposed } from './spot-clip-composed';
import { composedCharacterOf } from './spot-composed-character-of';
import type { SpotDocument } from './spot-document';

/**
 * O `ClipContext.composed` de um candidato (change 62, task 1.9; contrato da 61, D-17 e D-20): a cor-chave do fundo da
 * imagem que o motor recebeu (guardada com as entradas da rodada) e o enquadramento do personagem. `undefined` nos modos
 * atuais, que seguem sem matte nem conferência de recorte, e antes de a rodada montar a entrada (ainda não há cor-chave).
 */
export function composedClipOf(
  document: SpotDocument,
  saved: { keyColor?: McCutoutKeyColor } | null,
): SpotClipComposed | undefined {
  const character = composedCharacterOf(document);
  if (!character || !saved?.keyColor) return undefined;
  return { keyColor: saved.keyColor, framing: character.framing };
}
