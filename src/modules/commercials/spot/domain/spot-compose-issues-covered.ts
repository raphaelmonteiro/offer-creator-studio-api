import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeWarning, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';
import { rectOverlapArea } from './spot-compose-rect-overlap';

/** Sobreposição de até esta área (frações da peça) não cobre: dois cards que só se tocam não são pendência (D-10). */
export const SPOT_COMPOSE_COVER_AREA_TOLERANCE = 0.001;

/**
 * Card coberto por outro card (D-10): em cada bloco de ofertas visível, o card A é coberto pelo primeiro card
 * desenhado depois dele (na ordem de `cards`, o de depois fica por cima) cuja interseção com A passa da tolerância.
 * A pendência fica no card de baixo e cita o de cima; a foto do card é o card inteiro (D-10 da 56), então vale qualquer
 * parte dele.
 */
export const cardCoveredIssue: SpotComposeIssueRule = ({ document }) =>
  composeBlocksOf(document, 'offers')
    .filter((block) => block.visible)
    .flatMap((block) =>
      block.cards.flatMap((below, index) => {
        const above = block.cards
          .slice(index + 1)
          .find(
            (card) => rectOverlapArea(below.rect, card.rect) > SPOT_COMPOSE_COVER_AREA_TOLERANCE,
          );
        return above
          ? [
              composeWarning(
                'SPOT_COMPOSE_CARD_COVERED',
                `O card "${below.name}" está embaixo do card "${above.name}". Afaste os cards se quiser que os dois apareçam.`,
                { part: SPOT_COMPOSE_PARTS.offers, blockId: block.id, elementId: below.id },
              ),
            ]
          : [];
      }),
    );
