import { composeBlockRects } from './spot-compose-block-rects';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';

describe('composeBlockRects', () => {
  it('ofertas: o retângulo do bloco e o de cada um dos 6 cards', () => {
    const offers = composeBlock(composeDescriptorFixture(), 'offers');
    const rects = composeBlockRects(offers);
    expect(rects).toHaveLength(7);
    expect(rects[0]).toEqual(offers.rect);
    expect(rects.slice(1)).toEqual(offers.cards.map((card) => card.rect));
  });

  it('topo e rodapé: o bloco e só os elementos visíveis (o telefone escondido do rodapé não entra)', () => {
    const footer = composeBlock(composeDescriptorFixture(), 'footer');
    expect(composeBlockRects(footer)).toEqual([
      footer.rect,
      footer.elements[0].rect,
      footer.elements[2].rect,
    ]);
    const header = composeBlock(composeDescriptorFixture(), 'header');
    expect(composeBlockRects(header)).toHaveLength(3);
  });

  it('fundo e personagem não desenham retângulo próprio', () => {
    const descriptor = composeDescriptorFixture();
    expect(composeBlockRects(composeBlock(descriptor, 'background'))).toEqual([]);
    expect(composeBlockRects(composeBlock(descriptor, 'character'))).toEqual([]);
  });
});
