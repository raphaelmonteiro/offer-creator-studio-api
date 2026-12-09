import type { SpotComposeBlock, SpotComposeDescriptor } from './spot-compose-descriptor';

/** Um uso de foto da galeria na peça: o card, a imagem do cabeçalho ou do rodapé, ou o fundo importado. */
export interface SpotComposeGalleryRef {
  imageId: string;
  blockId: string;
  /** O card ou o elemento; `null` no fundo. */
  elementId: string | null;
  /** Como a mensagem chama a foto. */
  label: string;
}

function refsOfBlock(block: SpotComposeBlock): SpotComposeGalleryRef[] {
  const blockId = block.id;
  if (block.type === 'offers') {
    return block.cards.flatMap((card) =>
      card.galleryImageId === null
        ? []
        : [
            {
              imageId: card.galleryImageId,
              blockId,
              elementId: card.id,
              label: `A foto de "${card.name}"`,
            },
          ],
    );
  }
  if (block.type === 'background') {
    return block.fill.kind === 'image'
      ? [{ imageId: block.fill.imageId, blockId, elementId: null, label: 'A imagem do fundo' }]
      : [];
  }
  if (block.type === 'character') return [];
  const where = block.type === 'header' ? 'cabeçalho' : 'rodapé';
  return block.elements.flatMap((element) =>
    element.kind === 'image'
      ? [
          {
            imageId: element.imageId,
            blockId,
            elementId: element.id,
            label: `A imagem do ${where}`,
          },
        ]
      : [],
  );
}

/** Todos os usos, de blocos visíveis e escondidos, na ordem do descritor. */
export const composeGalleryRefsOf = (descriptor: SpotComposeDescriptor): SpotComposeGalleryRef[] =>
  descriptor.blocks.flatMap(refsOfBlock);
