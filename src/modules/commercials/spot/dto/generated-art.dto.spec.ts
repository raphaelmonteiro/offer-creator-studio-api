import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GeneratedSpotArtDto } from './generated-art.dto';

const UUID = '11111111-1111-4111-8111-111111111111';
const item = { galleryImageId: UUID, name: 'Arroz', price: '24,90' };
const ok = { background: { type: 'solid', color: '#1F4E79' }, format: '4:5', items: [item] };

async function errors(body: object): Promise<string[]> {
  const found = await validate(plainToInstance(GeneratedSpotArtDto, body));
  const paths = (list: typeof found, prefix = ''): string[] =>
    list.flatMap((e) => [
      ...(e.constraints ? [`${prefix}${e.property}`] : []),
      ...paths(e.children ?? [], `${prefix}${e.property}.`),
    ]);
  return paths(found);
}

describe('GeneratedSpotArtDto (forma, 400)', () => {
  it('corpo mínimo e cor em minúsculas são válidos; unidade vazia vira ausente', async () => {
    expect(await errors(ok)).toEqual([]);
    expect(await errors({ ...ok, background: { type: 'solid', color: '#1f4e79' } })).toEqual([]);
    expect(await errors({ ...ok, items: [{ ...item, unit: '  ' }], clientId: UUID })).toEqual([]);
    expect(
      plainToInstance(GeneratedSpotArtDto, { ...ok, items: [{ ...item, unit: '' }] }).items[0].unit,
    ).toBeUndefined();
  });

  it('cor inválida, gradient e image são 400', async () => {
    expect(await errors({ ...ok, background: { type: 'solid', color: 'azul' } })).toContain(
      'background.color',
    );
    expect(await errors({ ...ok, background: { type: 'solid', color: '#FFF' } })).toContain(
      'background.color',
    );
    expect(await errors({ ...ok, background: { type: 'gradient', color: '#FFFFFF' } })).toContain(
      'background.type',
    );
    expect(await errors({ ...ok, background: { type: 'image', color: '#FFFFFF' } })).toContain(
      'background.type',
    );
  });

  it('formato 16:9 e 1:1 são 400', async () => {
    expect(await errors({ ...ok, format: '16:9' })).toContain('format');
    expect(await errors({ ...ok, format: '1:1' })).toContain('format');
  });

  it('nome vazio ou > 60, unidade > 20, preço fora do padrão, uuid inválido', async () => {
    const bad = (over: object) => errors({ ...ok, items: [{ ...item, ...over }] });
    expect(await bad({ name: '   ' })).toContain('items.0.name');
    expect(await bad({ name: 'a'.repeat(61) })).toContain('items.0.name');
    expect(await bad({ unit: 'u'.repeat(21) })).toContain('items.0.unit');
    expect(await bad({ price: 'abc' })).toContain('items.0.price');
    expect(await bad({ price: '12345,00' })).toContain('items.0.price');
    expect(await bad({ galleryImageId: 'x' })).toContain('items.0.galleryImageId');
    expect(await errors({ ...ok, clientId: 'x' })).toContain('clientId');
  });

  it('corpo sem items é 400; 0 itens ou 7 itens passam na forma (a contagem é regra 422)', async () => {
    expect(await errors({ ...ok, items: undefined })).toContain('items');
    expect(await errors({ ...ok, items: [] })).toEqual([]);
    expect(await errors({ ...ok, items: Array(7).fill(item) })).toEqual([]);
  });

  it('nome e unidade com caractere de controle são 400 (R1); tab e quebra de linha passam', async () => {
    expect(await errors({ ...ok, items: [{ ...item, name: 'Arroz \u0007 Tio' }] })).toContain(
      'items.0.name',
    );
    expect(await errors({ ...ok, items: [{ ...item, unit: 'k\u0000g' }] })).toContain(
      'items.0.unit',
    );
    expect(await errors({ ...ok, items: [{ ...item, name: 'Arroz\tTio' }] })).toEqual([]);
  });
});
