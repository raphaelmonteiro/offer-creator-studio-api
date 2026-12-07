import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';
import { composedSpeechLines } from './spot-compose-speech';

/** Sem bloco do personagem: falta escolher um (a tela cria o bloco). */
export const characterMissingIssue: SpotComposeIssueRule = ({ document }) =>
  composeBlocksOf(document, 'character').length > 0
    ? []
    : [
        composeIssue('SPOT_COMPOSE_CHARACTER_MISSING', 'Falta o personagem', {
          part: SPOT_COMPOSE_PARTS.character,
        }),
      ];

/** Sem nada para o personagem dizer (abertura, oferta falada ou fechamento) não há vídeo: o motor anima uma fala. */
export const speechMissingIssue: SpotComposeIssueRule = ({ document }) =>
  composedSpeechLines(document).length > 0
    ? []
    : [
        composeIssue('SPOT_COMPOSE_SPEECH_MISSING', 'Escreva o que o personagem vai falar', {
          part: SPOT_COMPOSE_PARTS.offers,
          blockId: composeBlocksOf(document, 'offers')[0]?.id,
          field: 'speech',
        }),
      ];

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
