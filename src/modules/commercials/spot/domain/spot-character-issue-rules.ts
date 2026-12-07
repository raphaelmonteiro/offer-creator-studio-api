import { composeBlocksOf } from './spot-compose-blocks-of';
import {
  composeIssue,
  composeWarning,
  SPOT_COMPOSE_PARTS,
  SpotComposeIssueRule,
} from './spot-compose-issue';
import { characterCoversOf } from './spot-character-coverage';
import { cutLineTouchOf } from './spot-character-cut';
import { isCutFraming } from './spot-character-fit';
import { isCutoutContextReady } from './spot-character-rule-context';
import type { SpotComposeFraming } from './spot-compose-descriptor';

/**
 * Pendências da parte 5 (change 61, D-6, D-11, D-12), registradas em `SPOT_COMPOSE_ISSUE_RULES`. Leem `input.character`
 * do carregador do contexto: sem ele (`null`: sem bloco, kit apagado, ficha em rascunho) não fazem nada, e nenhuma
 * roda com o personagem escondido (a pendência `SPOT_COMPOSE_CHARACTER_HIDDEN` da 56 é a que aparece).
 */

const LOOSE_LABEL: Partial<Record<SpotComposeFraming, string>> = {
  bust: 'O busto',
  half_body: 'O meio corpo',
};

/**
 * Busto ou meio corpo solto: a linha do corte não encosta numa borda da peça nem na de um bloco visível (D-6). Calculada
 * pela geometria (`cutLineTouchOf`), nunca pelo `cut.touches` gravado. Com o recorte em falha não roda: só a pendência
 * do recorte aparece (D-22), uma causa e uma ação por vez.
 */
export const cutLooseIssue: SpotComposeIssueRule = ({ document, character }) =>
  character && isCutoutContextReady(character.cutout)
    ? composeBlocksOf(document, 'character')
        .filter((block) => block.visible && isCutFraming(block.framing))
        .filter((block) => cutLineTouchOf(document, block) === null)
        .map((block) =>
          composeWarning(
            'SPOT_COMPOSE_CUT_LOOSE',
            `${LOOSE_LABEL[block.framing]} está solto no meio da peça. Encoste a linha do corte numa borda da peça ou na borda de um bloco.`,
            { part: SPOT_COMPOSE_PARTS.character, blockId: block.id },
          ),
        )
    : [];

/** O personagem cobre um alvo (D-11): uma pendência por elemento coberto, na ordem preço, nome, foto, logo, texto. */
export const characterCoversIssue: SpotComposeIssueRule = ({ document, character }) =>
  characterCoversOf(document, character).map((cover) =>
    composeWarning('SPOT_COMPOSE_CHARACTER_COVERS', cover.message, {
      part: SPOT_COMPOSE_PARTS.character,
      blockId: composeBlocksOf(document, 'character')[0].id,
      elementId: cover.elementId,
    }),
  );

/** A vista mestre do kit não recorta limpo (D-12): não há como compor o personagem sobre a arte antes do custo. */
export const characterCutoutFailedIssue: SpotComposeIssueRule = ({ document, character }) =>
  composeBlocksOf(document, 'character')
    .filter((block) => block.visible && character && !isCutoutContextReady(character.cutout))
    .map((block) =>
      composeIssue(
        'SPOT_COMPOSE_CHARACTER_CUTOUT_FAILED',
        'Não foi possível recortar o personagem para compor sobre a arte. Troque o personagem ou refaça a vista mestre na ficha dele.',
        { part: SPOT_COMPOSE_PARTS.character, blockId: block.id },
      ),
    );
