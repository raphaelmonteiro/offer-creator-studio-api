import { SpotRuleError } from './spot-errors';
import {
  descriptorHash,
  normalizeColor,
  normalizeTypedItem,
  normalizeTypedItems,
  normalizeTypedPrice,
  SpotPieceDescriptor,
} from './spot-piece-descriptor';

const UUID = '11111111-1111-4111-8111-111111111111';
const item = { galleryImageId: UUID, name: 'Arroz Tio João 5kg', price: '24,90' };

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (err) {
    return (err as SpotRuleError).code;
  }
  return undefined;
};

describe('normalizeTypedPrice', () => {
  it.each([
    ['24,90', '24,90'],
    ['24.9', '24,90'],
    ['24', '24,00'],
    ['0,79', '0,79'],
    ['1234,5', '1234,50'],
  ])('%s → %s', (raw, out) => expect(normalizeTypedPrice(raw)).toBe(out));

  it.each(['0', '0,00', '0.0', 'abc', '', '12345', '1,234', 'R$ 5,00'])('%s é recusado', (raw) =>
    expect(normalizeTypedPrice(raw)).toBeNull(),
  );
});

describe('normalizeTypedItem', () => {
  it('apara nome, normaliza preço e transforma unidade vazia em ausente', () => {
    expect(normalizeTypedItem({ ...item, name: '  Arroz  ', price: '5.5', unit: ' ' }, 0)).toEqual({
      galleryImageId: UUID,
      name: 'Arroz',
      price: '5,50',
      unit: null,
    });
    expect(normalizeTypedItem({ ...item, unit: ' kg ' }, 0).unit).toBe('kg');
  });

  it('nome ilegível (arquivo, código) → SPOT_OFFER_NAME_UNREADABLE com itemIndex', () => {
    for (const name of ['IMG_2231.png', '7891234567890', '12']) {
      let err: SpotRuleError | undefined;
      try {
        normalizeTypedItem({ ...item, name }, 2);
      } catch (e) {
        err = e as SpotRuleError;
      }
      expect(err?.code).toBe('SPOT_OFFER_NAME_UNREADABLE');
      expect(err?.details).toEqual({ itemIndex: 2 });
      expect(err?.message).toContain('item 3');
    }
  });

  it('preço zero → SPOT_OFFER_PRICE_UNREADABLE', () => {
    expect(codeOf(() => normalizeTypedItem({ ...item, price: '0,00' }, 0))).toBe(
      'SPOT_OFFER_PRICE_UNREADABLE',
    );
  });

  it('o menor itemIndex falha primeiro', () => {
    const items = [item, { ...item, name: 'x.png' }, { ...item, price: '0' }];
    let err: SpotRuleError | undefined;
    try {
      normalizeTypedItems(items);
    } catch (e) {
      err = e as SpotRuleError;
    }
    expect(err?.details).toEqual({ itemIndex: 1 });
  });
});

describe('descriptorHash', () => {
  const base = (): SpotPieceDescriptor => ({
    layoutVersion: 1,
    background: { type: 'solid', color: normalizeColor('#1f4e79') },
    format: '4:5',
    client: null,
    items: [{ ...item, unit: null, imageUrl: '/uploads/gallery/a.png' }],
  });

  it('cor normalizada em maiúsculas e hash estável', () => {
    expect(base().background.color).toBe('#1F4E79');
    expect(descriptorHash(base())).toBe(descriptorHash(base()));
  });

  it.each([
    ['cor', (d: SpotPieceDescriptor) => (d.background.color = '#000000')],
    ['formato', (d: SpotPieceDescriptor) => (d.format = '9:16')],
    ['preço', (d: SpotPieceDescriptor) => (d.items[0].price = '25,90')],
    ['unidade', (d: SpotPieceDescriptor) => (d.items[0].unit = 'kg')],
    ['foto', (d: SpotPieceDescriptor) => (d.items[0].imageUrl = '/uploads/gallery/b.png')],
    [
      'cliente',
      (d: SpotPieceDescriptor) => (d.client = { id: UUID, name: 'M', logoUrl: '/uploads/l.png' }),
    ],
  ])('muda com %s', (_name, mutate) => {
    const other = base();
    mutate(other);
    expect(descriptorHash(other)).not.toBe(descriptorHash(base()));
  });
});
