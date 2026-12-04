import type { SpotComposeBlock, SpotComposeRect } from './spot-compose-descriptor';

/**
 * Os retângulos em que um bloco desenha, em fração da peça: o do próprio bloco, os dos elementos visíveis do topo e do
 * rodapé e os dos cards (um card pode passar da borda do bloco). O fundo e o personagem não entram: o fundo ocupa a
 * peça toda e o personagem não vai na arte.
 */
export function composeBlockRects(block: SpotComposeBlock): SpotComposeRect[] {
  if (block.type === 'background' || block.type === 'character') return [];
  if (block.type === 'offers') return [block.rect, ...block.cards.map((card) => card.rect)];
  return [
    block.rect,
    ...block.elements.filter((element) => element.visible).map((element) => element.rect),
  ];
}
