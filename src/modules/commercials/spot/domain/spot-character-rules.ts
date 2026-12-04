import { SpotRuleError } from './spot-errors';
import { faceRectOf } from './spot-character-face-rect';
import { characterMinPct, isCutFraming } from './spot-character-fit';
import { cutMinRatioOf } from './spot-character-figure';
import { isCutoutContextReady, SpotCharacterRuleContext } from './spot-character-rule-context';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeCharacterBlock, SpotComposeDescriptor } from './spot-compose-descriptor';
import type { SpotComposeDocumentRule } from './spot-compose-rule-context';
import { CHARACTER_TOO_SMALL_MESSAGE, insideFrame } from './spot-compose-rules-geometry';

/**
 * Regras 422 do personagem da parte 5 (change 61, D-3, D-7, D-9), registradas em `SPOT_COMPOSE_DOCUMENT_RULES` depois
 * das da 56. Leem `ctx.character`: sem ele (sem bloco, kit apagado, ficha em rascunho) não fazem nada, e com o
 * recorte em falha só vale o piso de 18 %. O inteiro continua com `characterSizeRule` da 56 (o mínimo dele é o piso).
 */

/** Folga só para a conta de ponto flutuante dos mínimos. */
const EPSILON = 1e-9;

/** Os blocos de personagem com o contexto deles; nada se não há contexto. */
function withContext(
  descriptor: SpotComposeDescriptor,
  character: SpotCharacterRuleContext | null | undefined,
): Array<[SpotComposeCharacterBlock, SpotCharacterRuleContext]> {
  return character
    ? composeBlocksOf(descriptor, 'character').map((block) => [block, character])
    : [];
}

/**
 * Mínimo do meio corpo, do busto e do cortado na borda (D-7): a escala da figura nunca fica menor que a do inteiro com
 * 18 % de altura; busto e meio corpo medem a largura (também ≥ 18 %), o cortado mede a altura. Com o recorte em
 * falha, só o piso de 18 %.
 */
export const characterMinSizeRule: SpotComposeDocumentRule = (
  descriptor,
  { config, character },
) => {
  const floorPct = config.characterMinHeightPct;
  for (const [block, { cutout }] of withContext(descriptor, character)) {
    if (block.framing === 'full') continue;
    const minPct = isCutoutContextReady(cutout)
      ? characterMinPct({
          figure: cutout,
          framing: block.framing,
          cutRatio: block.cut.ratio,
          format: descriptor.format,
          floorPct,
        })
      : floorPct;
    const measuredPct = (block.framing === 'edge_cut' ? block.rect.h : block.rect.w) * 100;
    if (measuredPct >= minPct - EPSILON) continue;
    throw new SpotRuleError('SPOT_COMPOSE_CHARACTER_TOO_SMALL', CHARACTER_TOO_SMALL_MESSAGE, {
      blockId: block.id,
      minPct,
    });
  }
};

/** A linha do corte do busto e do meio corpo não passa pelo rosto: fica em `pescoço + 0,03` ou abaixo (D-3). */
export const characterCutOnFaceRule: SpotComposeDocumentRule = (descriptor, { character }) => {
  for (const [block, { cutout }] of withContext(descriptor, character)) {
    const ratio = block.cut.ratio;
    if (!isCutoutContextReady(cutout) || !isCutFraming(block.framing) || ratio === null) continue;
    const minRatio = cutMinRatioOf(cutout.neckRatio);
    if (ratio >= minRatio - EPSILON) continue;
    throw new SpotRuleError(
      'SPOT_COMPOSE_CUT_ON_FACE',
      'A linha do corte não pode passar pelo rosto. Ela para logo abaixo do queixo.',
      { blockId: block.id, minRatio },
    );
  }
};

/** A caixa do rosto fica inteira dentro da peça (D-9); o resto do personagem pode passar das bordas. */
export const characterFaceInFrameRule: SpotComposeDocumentRule = (descriptor, { character }) => {
  for (const [block, { cutout }] of withContext(descriptor, character)) {
    if (!isCutoutContextReady(cutout)) continue;
    const face = faceRectOf({
      figure: cutout,
      framing: block.framing,
      cutRatio: block.cut.ratio,
      rect: block.rect,
    });
    if (insideFrame(face)) continue;
    throw new SpotRuleError(
      'SPOT_COMPOSE_OUT_OF_FRAME',
      'O rosto do personagem precisa ficar dentro da peça: traga-o para dentro.',
      { blockId: block.id },
    );
  }
};
