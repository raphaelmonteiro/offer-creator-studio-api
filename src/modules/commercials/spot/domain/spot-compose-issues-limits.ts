import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';

/** Mais cards que `cardsMax` é pendência, não erro (D-29): o rascunho guarda, o vídeo não sai. */
export const cardsLimitIssue: SpotComposeIssueRule = ({ document, config }) =>
  composeBlocksOf(document, 'offers')
    .filter((block) => block.cards.length > config.cardsMax)
    .map((block) =>
      composeIssue(
        'SPOT_COMPOSE_CARDS_LIMIT',
        `A peça tem ${block.cards.length} cards, e o máximo é ${config.cardsMax}. Remova um card para criar o vídeo.`,
        { part: SPOT_COMPOSE_PARTS.offers, blockId: block.id, field: 'cards' },
      ),
    );

/** Card visível sem foto: a pendência aponta o card, um a um, e o vídeo não sai até escolher a foto. */
export const cardPhotoMissingIssue: SpotComposeIssueRule = ({ document }) =>
  composeBlocksOf(document, 'offers')
    .filter((block) => block.visible)
    .flatMap((block) =>
      block.cards
        .filter((card) => card.galleryImageId === null)
        .map((card) =>
          composeIssue('SPOT_COMPOSE_CARD_NO_PHOTO', `Falta a foto de "${card.name}".`, {
            part: SPOT_COMPOSE_PARTS.offers,
            blockId: block.id,
            elementId: card.id,
            field: 'galleryImageId',
          }),
        ),
    );

/**
 * No máximo uma pendência por bloco de ofertas quando há mais falados que `spokenMax` (D-29, PV-7):
 * no card da primeira ordem de fala acima do limite (`spokenMax` + 1 quando a fala é contínua),
 * como `cardsLimitIssue`. A mesma frase por card repetiria o texto de ajuda do painel.
 */
export const spokenLimitIssue: SpotComposeIssueRule = ({ document, config }) =>
  composeBlocksOf(document, 'offers').flatMap((block) => {
    const over = block.cards
      .filter((card) => card.spokenOrder !== null && card.spokenOrder > config.spokenMax)
      .sort((a, b) => a.spokenOrder - b.spokenOrder);
    return over.length === 0
      ? []
      : [
          composeIssue(
            'SPOT_OFFER_COUNT_INVALID',
            `O personagem fala no máximo ${config.spokenMax} ofertas. Para falar esta, marque outra como "só na tela".`,
            {
              part: SPOT_COMPOSE_PARTS.offers,
              blockId: block.id,
              elementId: over[0].id,
              field: 'spokenOrder',
            },
          ),
        ];
  });
