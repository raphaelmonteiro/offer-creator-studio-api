import { buildTypedOfferBeat, SpotDocument } from './spot-document';
import { descriptorFromDocument } from './spot-piece-regenerate';

const G = '22222222-2222-4222-8222-222222222222';
const item = (name: string, price: string, unit: string | null) => ({
  galleryImageId: G,
  imageUrl: `/uploads/g/${name}.png`,
  name,
  price,
  unit,
});
const doc = (over: Partial<SpotDocument['art']> = {}): SpotDocument =>
  ({
    art: {
      kind: 'generated',
      piece: {
        layoutVersion: 1,
        background: { type: 'solid', color: '#000000' },
        format: '9:16',
        client: null,
        itemBeatIds: ['b2', 'b1'],
      },
      ...over,
    },
    beats: [
      { id: 'op', kind: 'opening', text: 'Oi' },
      buildTypedOfferBeat('b1', item('Arroz', '5,00', 'kg')),
      buildTypedOfferBeat('b2', item('Feijão', '8,50', null)),
    ],
  }) as unknown as SpotDocument;

describe('descriptorFromDocument', () => {
  it('monta o descritor na ordem da grade (itemBeatIds), com os dados atuais dos beats', () => {
    expect(descriptorFromDocument(doc())).toEqual({
      layoutVersion: 1,
      background: { type: 'solid', color: '#000000' },
      format: '9:16',
      client: null,
      items: [item('Feijão', '8,50', null), item('Arroz', '5,00', 'kg')],
    });
  });

  it('documento sem peça, ou com beat ausente/do catálogo, é erro (nunca descritor pela metade)', () => {
    expect(() => descriptorFromDocument(doc({ kind: 'upload', piece: undefined }))).toThrow();
    const missing = doc();
    missing.art.piece.itemBeatIds = ['b1', 'zz'];
    expect(() => descriptorFromDocument(missing)).toThrow(/zz/);
  });
});
