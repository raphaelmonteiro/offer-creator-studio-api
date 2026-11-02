import { HttpException } from '@nestjs/common';
import { SpotGalleryItemsService } from './spot-gallery-items.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const item = (galleryImageId: string, over: object = {}) => ({
  galleryImageId,
  name: 'Arroz',
  price: '24,90',
  ...over,
});

function setup(rows: Array<{ id: string; url: string }>) {
  const findBy = jest.fn().mockResolvedValue(rows);
  const dataSource = { getRepository: () => ({ findBy }) };
  return { service: new SpotGalleryItemsService(dataSource as never), findBy };
}

describe('SpotGalleryItemsService.resolve', () => {
  it('resolve a foto de cada item e normaliza preço/unidade', async () => {
    const { service } = setup([
      { id: A, url: '/uploads/gallery/a.png' },
      { id: B, url: '/uploads/gallery/b.png' },
    ]);
    const out = await service.resolve([item(A, { price: '5.5' }), item(B, { unit: 'kg' })], 6);
    expect(out).toEqual([
      {
        galleryImageId: A,
        name: 'Arroz',
        price: '5,50',
        unit: null,
        imageUrl: '/uploads/gallery/a.png',
      },
      {
        galleryImageId: B,
        name: 'Arroz',
        price: '24,90',
        unit: 'kg',
        imageUrl: '/uploads/gallery/b.png',
      },
    ]);
  });

  it('o mesmo uuid em dois itens é aceito (consulta única)', async () => {
    const { service, findBy } = setup([{ id: A, url: '/uploads/gallery/a.png' }]);
    await expect(service.resolve([item(A), item(A)], 6)).resolves.toHaveLength(2);
    expect(findBy).toHaveBeenCalledTimes(1);
  });

  it('foto inexistente → 404 SPOT_GALLERY_IMAGE_NOT_FOUND com itemIndex', async () => {
    const { service } = setup([{ id: A, url: '/uploads/gallery/a.png' }]);
    const err = (await service.resolve([item(A), item(B)], 6).catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(404);
    expect(err.getResponse()).toMatchObject({
      code: 'SPOT_GALLERY_IMAGE_NOT_FOUND',
      details: { itemIndex: 1, galleryImageId: B },
    });
  });

  it('contagem 0 ou acima do máximo é 422 antes de consultar a galeria', async () => {
    const { service, findBy } = setup([]);
    await expect(service.resolve([], 6)).rejects.toMatchObject({
      code: 'SPOT_OFFER_COUNT_INVALID',
    });
    await expect(service.resolve(Array(7).fill(item(A)), 6)).rejects.toMatchObject({
      code: 'SPOT_OFFER_COUNT_INVALID',
      details: { count: 7, min: 1, max: 6 },
    });
    expect(findBy).not.toHaveBeenCalled();
  });

  it('nome ilegível vence a checagem da galeria (ordem do design)', async () => {
    const { service, findBy } = setup([]);
    await expect(service.resolve([item(A, { name: 'IMG_1.png' })], 6)).rejects.toMatchObject({
      code: 'SPOT_OFFER_NAME_UNREADABLE',
    });
    expect(findBy).not.toHaveBeenCalled();
  });
});

describe('SpotGalleryItemsService.resolve: teto da grade (R6)', () => {
  it('7 itens com MC_SPOT_OFFERS_MAX=8 → 422 SPOT_OFFER_COUNT_INVALID (não 500)', async () => {
    const { service } = setup([]);
    const items = Array.from({ length: 7 }, () => item(A));
    await expect(service.resolve(items, 8)).rejects.toMatchObject({
      code: 'SPOT_OFFER_COUNT_INVALID',
      details: { max: 6 },
    });
  });
});
