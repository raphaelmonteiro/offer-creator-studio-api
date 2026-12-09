import type { SpotComposeBlockType } from './spot-compose-descriptor';
import { composeGalleryRefsOf } from './spot-compose-gallery-refs-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';
import type { SpotComposeMissingRef } from './spot-compose-missing-ref';

const PART_OF_BLOCK: Record<SpotComposeBlockType, number> = {
  background: SPOT_COMPOSE_PARTS.background,
  header: SPOT_COMPOSE_PARTS.client,
  offers: SPOT_COMPOSE_PARTS.offers,
  footer: SPOT_COMPOSE_PARTS.footer,
  character: SPOT_COMPOSE_PARTS.character,
};

const missing = (refs: SpotComposeMissingRef[], kind: SpotComposeMissingRef['kind']) =>
  refs.filter((ref) => ref.kind === kind);

/** Uma foto da galeria que a peça usa foi apagada: a mensagem diz qual trocar, na parte onde ela está. */
export const imageGoneIssue: SpotComposeIssueRule = ({ document, missingRefs }) =>
  missing(missingRefs, 'gallery_image').map((ref) => {
    const use = composeGalleryRefsOf(document).find(
      (candidate) => candidate.blockId === ref.blockId && candidate.elementId === ref.elementId,
    );
    const block = document.blocks.find((candidate) => candidate.id === ref.blockId);
    return composeIssue(
      'SPOT_COMPOSE_IMAGE_GONE',
      `${use?.label ?? 'A foto de "esta oferta"'} não existe mais. Troque a foto.`,
      {
        part: PART_OF_BLOCK[block?.type ?? 'offers'],
        blockId: ref.blockId,
        elementId: ref.elementId,
      },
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
