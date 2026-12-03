import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';

/** Sem bloco do personagem: falta escolher um (a tela cria o bloco). */
export const characterMissingIssue: SpotComposeIssueRule = ({ document }) =>
  composeBlocksOf(document, 'character').length > 0
    ? []
    : [
        composeIssue('SPOT_COMPOSE_CHARACTER_MISSING', 'Falta o personagem', {
          part: SPOT_COMPOSE_PARTS.character,
        }),
      ];

/** Nenhum card com ordem de fala (lista vazia, bloco ausente ou todos "só na tela"). */
export const spokenOfferMissingIssue: SpotComposeIssueRule = ({ document }) => {
  const spoken = composeBlocksOf(document, 'offers').flatMap((block) =>
    block.cards.filter((card) => card.spokenOrder !== null),
  );
  return spoken.length > 0
    ? []
    : [
        composeIssue('SPOT_COMPOSE_SPOKEN_OFFER_MISSING', 'Falta pelo menos 1 oferta falada', {
          part: SPOT_COMPOSE_PARTS.offers,
          blockId: composeBlocksOf(document, 'offers')[0]?.id,
        }),
      ];
};

export const characterHiddenIssue: SpotComposeIssueRule = ({ document }) =>
  composeBlocksOf(document, 'character')
    .filter((block) => !block.visible)
    .map((block) =>
      composeIssue(
        'SPOT_COMPOSE_CHARACTER_HIDDEN',
        'O personagem está escondido. Mostre o personagem para criar o vídeo.',
        { part: SPOT_COMPOSE_PARTS.character, blockId: block.id },
      ),
    );

export const offersHiddenIssue: SpotComposeIssueRule = ({ document }) =>
  composeBlocksOf(document, 'offers')
    .filter((block) => !block.visible)
    .map((block) =>
      composeIssue(
        'SPOT_COMPOSE_OFFERS_HIDDEN',
        'As ofertas estão escondidas. Mostre as ofertas para criar o vídeo.',
        { part: SPOT_COMPOSE_PARTS.offers, blockId: block.id },
      ),
    );
