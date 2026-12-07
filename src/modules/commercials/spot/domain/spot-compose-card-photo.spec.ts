import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeGalleryRefsOf } from './spot-compose-gallery-refs-of';
import { cardPhotoMissingIssue } from './spot-compose-issues-limits';
import { composeIssueInput } from './spot-compose-rules.testutil';

const withoutPhoto = () => {
  const document = composeDescriptorFixture();
  const offers = composeBlock(document, 'offers');
  offers.cards[0].galleryImageId = null;
  return { document, offers, card: offers.cards[0] };
};

describe('card sem foto', () => {
  it('vira pendência que bloqueia o vídeo, apontando o card', () => {
    const { document, offers, card } = withoutPhoto();
    expect(cardPhotoMissingIssue(composeIssueInput({ document }))).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CARD_NO_PHOTO',
        message: `Falta a foto de "${card.name}".`,
        blockId: offers.id,
        elementId: card.id,
        blocksCreate: true,
      }),
    ]);
  });

  it('não cobra o bloco escondido nem procura a foto na galeria', () => {
    const { document, offers, card } = withoutPhoto();
    expect(composeGalleryRefsOf(document).some((ref) => ref.elementId === card.id)).toBe(false);
    offers.visible = false;
    expect(cardPhotoMissingIssue(composeIssueInput({ document }))).toEqual([]);
  });
});
