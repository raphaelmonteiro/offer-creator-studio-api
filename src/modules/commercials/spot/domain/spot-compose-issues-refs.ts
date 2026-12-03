import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';
import type { SpotComposeMissingRef } from './spot-compose-missing-ref';

const missing = (refs: SpotComposeMissingRef[], kind: SpotComposeMissingRef['kind']) =>
  refs.filter((ref) => ref.kind === kind);

/** A foto da galeria do card foi apagada: o nome do card (ou "esta foto") diz qual trocar. */
export const imageGoneIssue: SpotComposeIssueRule = ({ document, missingRefs }) =>
  missing(missingRefs, 'gallery_image').map((ref) => {
    const card = composeBlocksOf(document, 'offers')
      .flatMap((block) => block.cards)
      .find((candidate) => candidate.id === ref.elementId);
    return composeIssue(
      'SPOT_COMPOSE_IMAGE_GONE',
      `A foto de "${card?.name ?? 'esta oferta'}" não existe mais. Troque a foto.`,
      { part: SPOT_COMPOSE_PARTS.offers, blockId: ref.blockId, elementId: ref.elementId },
    );
  });

export const clientGoneIssue: SpotComposeIssueRule = ({ missingRefs }) =>
  missing(missingRefs, 'client').map((ref) =>
    composeIssue(
      'SPOT_COMPOSE_CLIENT_GONE',
      'O cliente da peça não existe mais. Escolha outro cliente.',
      { part: SPOT_COMPOSE_PARTS.client, blockId: ref.blockId, elementId: ref.elementId },
    ),
  );

export const characterGoneIssue: SpotComposeIssueRule = ({ missingRefs }) =>
  missing(missingRefs, 'kit').map((ref) =>
    composeIssue(
      'SPOT_COMPOSE_CHARACTER_GONE',
      'O personagem não está mais disponível. Escolha outro personagem.',
      { part: SPOT_COMPOSE_PARTS.character, blockId: ref.blockId, elementId: ref.elementId },
    ),
  );
