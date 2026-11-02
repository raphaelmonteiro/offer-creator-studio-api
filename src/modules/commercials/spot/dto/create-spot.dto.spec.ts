import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSpotDto } from './create-spot.dto';

const UUID = '11111111-1111-4111-8111-111111111111';
const ok = { title: 'x', artAssetId: UUID, kitId: UUID, offers: [{ productId: UUID }] };
const errors = async (body: object) =>
  (await validate(plainToInstance(CreateSpotDto, body))).map((e) => e.property);

describe('CreateSpotDto (forma, 400)', () => {
  it('corpo mínimo é válido', async () => expect(await errors(ok)).toEqual([]));
  it('tier luxo, preset dança, sem arte e título vazio são 400', async () => {
    expect(await errors({ ...ok, tier: 'luxo' })).toContain('tier');
    expect(await errors({ ...ok, preset: 'dança' })).toContain('preset');
    expect(await errors({ ...ok, artAssetId: undefined })).toContain('artAssetId');
    expect(await errors({ ...ok, title: '' })).toContain('title');
    expect(await errors({ ...ok, offers: [{ productId: 'x' }] })).toContain('offers');
  });
  it('região fora de 0..1 e texto livre acima de 140 caracteres', async () => {
    expect(await errors({ ...ok, region: { x: 2, y: 0, w: 0.4, h: 0.3 } })).toContain('region');
    expect(await errors({ ...ok, opening: 'a'.repeat(141) })).toContain('opening');
  });
});

describe('CreateSpotDto — origem de arte exclusiva e oferta digitada (400)', () => {
  const G = '22222222-2222-4222-8222-222222222222';
  const generated = { title: 'x', kitId: UUID, generatedArt: { assetId: G } };
  const typed = { galleryImageId: G, name: 'Arroz', price: '24,90' };

  it('peça montada sozinha, ou arte enviada sozinha, é válido', async () => {
    expect(await errors(generated)).toEqual([]);
    expect(await errors({ ...ok, offers: [typed, { productId: UUID }] })).toEqual([]);
  });

  it('nenhuma origem ou as duas → 400', async () => {
    expect(await errors({ title: 'x', kitId: UUID })).toEqual(
      expect.arrayContaining(['artAssetId', 'offers']),
    );
    expect(await errors({ ...ok, generatedArt: { assetId: G } })).toContain('generatedArt');
  });

  it('peça montada junto de offers, coverage ou sourceArt → 400', async () => {
    expect(await errors({ ...generated, offers: [typed] })).toContain('generatedArt');
    expect(await errors({ ...generated, coverage: { regions: [] } })).toContain('generatedArt');
    expect(await errors({ ...generated, sourceArt: { kind: 'social', id: 'x' } })).toContain(
      'generatedArt',
    );
  });

  it('generatedArt.assetId precisa ser uuid', async () => {
    expect(await errors({ ...generated, generatedArt: { assetId: 'x' } })).toContain(
      'generatedArt',
    );
  });

  it('arte enviada sem offers → 400', async () => {
    expect(await errors({ ...ok, offers: undefined })).toContain('offers');
  });

  it('oferta sem productId nem galleryImageId, ou com os dois → 400', async () => {
    expect(await errors({ ...ok, offers: [{}] })).toContain('offers');
    expect(await errors({ ...ok, offers: [{ ...typed, productId: UUID }] })).toContain('offers');
  });

  it('item digitado: nome vazio/> 60, preço fora do padrão, unidade > 20, sem nome ou preço → 400', async () => {
    for (const bad of [
      { name: ' ' },
      { name: 'a'.repeat(61) },
      { price: 'abc' },
      { unit: 'u'.repeat(21) },
      { name: undefined },
      { price: undefined },
    ]) {
      expect(await errors({ ...ok, offers: [{ ...typed, ...bad }] })).toContain('offers');
    }
    expect(await errors({ ...ok, offers: [{ ...typed, unit: '' }] })).toEqual([]);
  });
});

describe('CreateSpotDto: oferta digitada com caractere de controle (R1, R8)', () => {
  const typed = { galleryImageId: UUID, name: 'Arroz', price: '24,90' };
  const offerErrors = async (offer: object) =>
    (await validate(plainToInstance(CreateSpotDto, { ...ok, offers: [offer] }))).map(
      (e) => e.property,
    );

  it('nome e unidade com controle são 400; oferta limpa passa', async () => {
    expect(await offerErrors(typed)).toEqual([]);
    expect(await offerErrors({ ...typed, name: 'Arroz \u0007 Tio' })).toContain('offers');
    expect(await offerErrors({ ...typed, unit: 'k\u0001g' })).toContain('offers');
  });
});
