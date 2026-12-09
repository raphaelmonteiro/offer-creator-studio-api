import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SpotComposeCardDto } from '../dto/spot-compose-card.dto';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeGalleryRefsOf } from './spot-compose-gallery-refs-of';
import { placedCopy } from './spot-compose-image-copies.testutil';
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

  it('Card sem foto com cópias: a lista traz só a pendência de card sem foto, nenhuma por causa das cópias', () => {
    const { document, offers, card } = withoutPhoto();
    card.imageCopies = { count: 2 };
    const issues = cardPhotoMissingIssue(composeIssueInput({ document }));

    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CARD_NO_PHOTO',
        blockId: offers.id,
        elementId: card.id,
        blocksCreate: true,
      }),
    ]);
    expect(composeGalleryRefsOf(document).some((ref) => ref.elementId === card.id)).toBe(false);
  });

  it('Card sem foto com cópias soltas: só a pendência de card sem foto, nenhuma por causa das cópias', () => {
    const { document, offers, card } = withoutPhoto();
    card.imageCopies = { count: 2, placed: [placedCopy(0, 0.1, 0.1, 0.3)] };
    const issues = cardPhotoMissingIssue(composeIssueInput({ document }));

    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CARD_NO_PHOTO',
        blockId: offers.id,
        elementId: card.id,
        blocksCreate: true,
      }),
    ]);
    expect(composeGalleryRefsOf(document).some((ref) => ref.elementId === card.id)).toBe(false);
  });

  it('não cobra o bloco escondido nem procura a foto na galeria', () => {
    const { document, offers, card } = withoutPhoto();
    expect(composeGalleryRefsOf(document).some((ref) => ref.elementId === card.id)).toBe(false);
    offers.visible = false;
    expect(cardPhotoMissingIssue(composeIssueInput({ document }))).toEqual([]);
  });
});

describe('SpotComposeCardDto: a foto', () => {
  const errorsOf = (galleryImageId: unknown) => {
    const [card] = composeBlock(composeDescriptorFixture(), 'offers').cards;
    return validateSync(plainToInstance(SpotComposeCardDto, { ...card, galleryImageId })).filter(
      (error) => error.property === 'galleryImageId',
    );
  };

  it('aceita null (card sem foto) e recusa ausente ou texto que não é id', () => {
    expect(errorsOf(null)).toEqual([]);
    expect(errorsOf(undefined)).not.toEqual([]);
    expect(errorsOf('foto')).not.toEqual([]);
  });
});
