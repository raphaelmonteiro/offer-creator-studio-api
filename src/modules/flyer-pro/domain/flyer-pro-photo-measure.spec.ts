import { isPhotoMeasure, packageTypeOf } from './flyer-pro-photo-measure';
import { photoMeasure } from '../testing/flyer-pro-photo-measure.testutil';

const BOX = { x: 0.292, y: 0.188, w: 0.416, h: 0.624 };
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

describe('isPhotoMeasure', () => {
  it.each([
    ['a medida do contrato', {}],
    ['fundo transparente', { background: 'transparent' }],
    ['cena com o arquivo inteiro', { background: 'scene', box: WHOLE }],
    ['caixa que encosta nas bordas', { box: { x: 0.0001, y: 0, w: 0.9999, h: 1 } }],
    ['sem quantidade e sem embalagem', { quantity: null, packageType: null }],
    ['quantidade em metros', { quantity: { value: 1.5, unit: 'm' } }],
  ])('aceita %s', (_name, change) => {
    expect(isPhotoMeasure(photoMeasure(change))).toBe(true);
  });

  it.each([
    ['largura zero', { box: { ...BOX, w: 0 } }],
    ['altura zero', { box: { ...BOX, h: 0 } }],
    ['x + w acima de 1', { box: { ...BOX, x: 0.6 } }],
    ['y + h acima de 1', { box: { ...BOX, y: 0.4 } }],
    ['fração negativa', { box: { ...BOX, x: -0.1 } }],
    ['cinco casas', { box: { ...BOX, x: 0.29205 } }],
    ['texto na caixa', { box: { ...BOX, x: '0.2' } }],
    ['caixa sem um lado', { box: { x: 0, y: 0, w: 1 } }],
    ['caixa com chave a mais', { box: { ...BOX, z: 0 } }],
    ['caixa nula', { box: null }],
    ['cena com recorte', { background: 'scene' }],
    ['fundo desconhecido', { background: 'white' }],
    ['unidade litros', { quantity: { value: 1, unit: 'litros' } }],
    ['quilo sem converter', { quantity: { value: 1, unit: 'kg' } }],
    ['quantidade negativa', { quantity: { value: -1, unit: 'g' } }],
    ['quantidade zero', { quantity: { value: 0, unit: 'g' } }],
    ['quantidade infinita', { quantity: { value: Infinity, unit: 'g' } }],
    ['quantidade em texto', { quantity: { value: '1', unit: 'g' } }],
    ['quantidade ausente como texto vazio', { quantity: '' }],
    ['embalagem "desconhecido"', { packageType: 'desconhecido' }],
    ['embalagem fora da lista', { packageType: 'saco' }],
    ['embalagem como texto vazio', { packageType: '' }],
    ['galleryImageId que não é UUID', { galleryImageId: 'lata' }],
    ['galleryImageId nulo', { galleryImageId: null }],
    ['chave a mais', { version: 1 }],
  ])('recusa %s', (_name, change) => {
    expect(isPhotoMeasure(photoMeasure(change))).toBe(false);
  });

  it.each(['background', 'box', 'galleryImageId', 'packageType', 'quantity'])(
    'recusa a medida sem a chave %s',
    (key) => {
      const measure: Record<string, unknown> = photoMeasure();
      delete measure[key];

      expect(isPhotoMeasure(measure)).toBe(false);
    },
  );

  it.each([null, undefined, 1, 'medida', [], [photoMeasure()]])(
    'recusa %p no lugar do objeto',
    (value) => {
      expect(isPhotoMeasure(value)).toBe(false);
    },
  );
});

describe('packageTypeOf', () => {
  it('a embalagem da Galeria; "desconhecido", ausente ou fora da lista é null', () => {
    expect(['lata', 'desconhecido', undefined, 'saco'].map(packageTypeOf)).toEqual([
      'lata',
      null,
      null,
      null,
    ]);
  });
});
