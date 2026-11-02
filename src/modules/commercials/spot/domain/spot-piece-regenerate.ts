import type { SpotDocument, SpotOfferBeat } from './spot-document';
import type { SpotPieceDescriptor } from './spot-piece-descriptor';

/**
 * Descritor da peça a partir do documento (fonte única: `art.piece` + os beats de oferta): é o que
 * `update_offer` usa para REGERAR a arte com o mesmo layout (mesma cor, formato, logo e ordem).
 * Beat que sumiu ou que não é digitado quebra o documento: erro, nunca descritor pela metade.
 */
export function descriptorFromDocument(document: SpotDocument): SpotPieceDescriptor {
  const piece = document.art.piece;
  if (document.art.kind !== 'generated' || !piece) {
    throw new Error('Documento sem peça montada: nada a regerar');
  }
  const items = piece.itemBeatIds.map((id) => {
    const beat = document.beats.find((b): b is SpotOfferBeat => b.kind === 'offer' && b.id === id);
    if (!beat || beat.source !== 'typed') {
      throw new Error(`Beat ${id} da peça montada não é uma oferta digitada`);
    }
    return {
      galleryImageId: beat.galleryImageId,
      imageUrl: beat.snapshot.imageUrl as string,
      name: beat.snapshot.name,
      price: beat.snapshot.price,
      unit: beat.snapshot.unit,
    };
  });
  const { itemBeatIds: _ids, ...rest } = piece;
  return { ...rest, items };
}
