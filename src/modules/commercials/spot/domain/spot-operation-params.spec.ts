import { parseOperationParams } from './spot-operation-params';

const ID = '11111111-1111-4111-8111-111111111111';
const bad = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { status: number; response: { code: string } }).status;
  }
  return null;
};

describe('parseOperationParams (forma de `params`, 400)', () => {
  it('produce e generate_another ignoram params', () => {
    expect(parseOperationParams('produce', undefined)).toEqual({ operation: 'produce' });
    expect(parseOperationParams('generate_another', { x: 1 })).toEqual({
      operation: 'generate_another',
    });
  });

  it('update_offer exige offerBeatId uuid; productId opcional uuid', () => {
    expect(parseOperationParams('update_offer', { offerBeatId: ID })).toEqual({
      operation: 'update_offer',
      offerBeatId: ID,
    });
    expect(parseOperationParams('update_offer', { offerBeatId: ID, productId: ID })).toMatchObject({
      productId: ID,
    });
    expect(bad(() => parseOperationParams('update_offer', {}))).toBe(400);
    expect(
      bad(() => parseOperationParams('update_offer', { offerBeatId: ID, productId: 'x' })),
    ).toBe(400);
  });

  it('edit_script: ao menos um texto de 1 a 140 caracteres', () => {
    expect(parseOperationParams('edit_script', { closing: ' Volte sempre! ' })).toMatchObject({
      closing: 'Volte sempre!',
    });
    expect(bad(() => parseOperationParams('edit_script', {}))).toBe(400);
    expect(bad(() => parseOperationParams('edit_script', { opening: 'x'.repeat(141) }))).toBe(400);
  });

  it('set_region e set_preset', () => {
    expect(
      parseOperationParams('set_region', { region: { x: 0, y: 0.1, w: 0.4, h: 0.3 } }),
    ).toMatchObject({ region: { x: 0, y: 0.1, w: 0.4, h: 0.3 } });
    expect(bad(() => parseOperationParams('set_region', { region: { x: 'a' } }))).toBe(400);
    expect(
      bad(() => parseOperationParams('set_region', { region: { x: 0, y: 0, w: 0, h: 1 } })),
    ).toBe(400);
    expect(parseOperationParams('set_preset', { preset: 'aponta' })).toEqual({
      operation: 'set_preset',
      preset: 'aponta',
    });
    expect(bad(() => parseOperationParams('set_preset', { preset: 'dança' }))).toBe(400);
  });
});

describe('parseOperationParams: caractere de controle (R1)', () => {
  it.each(['name', 'unit'])('%s com caractere de controle é 400', (field) => {
    expect(() =>
      parseOperationParams('update_offer', { offerBeatId: ID, [field]: 'Arroz \u0007 Tio' }),
    ).toThrow(/caracteres de controle/);
  });
});
