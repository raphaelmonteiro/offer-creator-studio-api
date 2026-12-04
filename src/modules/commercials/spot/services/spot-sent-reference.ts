import type { SpotDocument } from '../domain/spot-document';
import { composedCharacterOf } from '../domain/spot-composed-character-of';
import type { SpotCharacterCutoutService } from './spot-character-cutout.service';
import type { SpotModelFacingService } from './spot-model-facing.service';

/** O que o motor VIU, refeito localmente: o PNG e o tamanho (a referência do alinhamento da janela). */
export interface SentReference {
  width: number;
  height: number;
  png: Buffer;
}

/**
 * A mesma entrada da rodada, refeita sem custo para o alinhamento do ingest. No spot composto a entrada é a figura do
 * personagem sobre a cor-chave (`composedCharacter` e o corpo da vista mestre, como em `SpotClipInputsService`); nos outros
 * modos é a de hoje, sem corpo nem personagem. Falha de quem a monta sobe: o ingest a trata como "referência indisponível".
 */
export async function sentReferenceOf(
  deps: { modelFacing: SpotModelFacingService; cutout: SpotCharacterCutoutService },
  args: { art: Buffer; document: SpotDocument; aspectRatios: string[] | null },
): Promise<SentReference> {
  const { art, document, aspectRatios } = args;
  const composedCharacter = composedCharacterOf(document);
  const built = await deps.modelFacing.build({
    art,
    document,
    aspectRatios,
    ...(composedCharacter
      ? {
          composedCharacter,
          characterCutout: await deps.cutout.build(document.character.masterViewAssetId),
        }
      : {}),
  });
  return { width: built.width, height: built.height, png: built.image };
}
