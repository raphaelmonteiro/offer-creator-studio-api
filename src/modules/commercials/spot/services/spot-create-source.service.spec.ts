import { HttpException } from '@nestjs/common';
import { SpotRuleError } from '../domain/spot-errors';
import { layoutSpotPiece } from '../domain/spot-piece-layout';
import { SpotCreateSourceService } from './spot-create-source.service';

const U = '11111111-1111-4111-8111-111111111111';
const G1 = '22222222-2222-4222-8222-222222222222';
const G2 = '33333333-3333-4333-8333-333333333333';
const P1 = '44444444-4444-4444-8444-444444444444';

const piece = {
  layoutVersion: 1,
  background: { type: 'solid', color: '#1F4E79' },
  format: '4:5',
  client: null,
  items: [
    { galleryImageId: G1, imageUrl: '/uploads/g/1.png', name: 'Arroz', price: '24,90', unit: 'kg' },
    { galleryImageId: G2, imageUrl: '/uploads/g/2.png', name: 'Feijão', price: '8,50', unit: null },
  ],
};

function setup(over: { asset?: unknown } = {}) {
  const art = {
    findOwned: jest.fn(async (_u: string, id: string) => {
      if ('asset' in over) {
        if (!over.asset) throw new Error('404');
        return over.asset;
      }
      return {
        id,
        width: 1080,
        height: 1350,
        contentHash: 'hash',
        metadata: { aspectRatio: '4:5' },
      };
    }),
  };
  const fromArt = { loadSource: jest.fn() };
  const products = {
    findOne: jest.fn(async (id: string) => ({ id, name: 'Sabão', price: 3.5 })),
  };
  const gallery = {
    resolveItems: jest.fn(async (items: Array<Record<string, string>>, indexes: number[]) =>
      items.map((it, p) => ({
        galleryImageId: it.galleryImageId,
        name: it.name,
        price: '9,90',
        unit: it.unit ?? null,
        imageUrl: `/uploads/gallery/${indexes[p]}.png`,
      })),
    ),
  };
  const service = new SpotCreateSourceService(
    art as never,
    fromArt as never,
    products as never,
    gallery as never,
  );
  return { service, art, products, gallery };
}

const generated = { title: 't', kitId: U, generatedArt: { assetId: U } };
const pieceAsset = { id: U, contentHash: 'png-hash', metadata: { piece } };
const fail = async (p: Promise<unknown>) =>
  (await p.catch((e) => e)) as HttpException & SpotRuleError;

describe('SpotCreateSourceService — peça montada', () => {
  it('beats digitados na ordem, cobertura do layout, janela inicial e composite', async () => {
    const { service } = setup({ asset: pieceAsset });
    const out = await service.resolve('u1', generated as never);
    const layout = layoutSpotPiece({
      format: '4:5',
      itemCount: 2,
      hasLogo: false,
      layoutVersion: 1,
    });
    expect(out.contextSource).toBe('composite');
    expect(out.mode).toBe('over_art');
    expect(out.region).toEqual(layout.window);
    expect(out.art).toMatchObject({
      assetId: U,
      hash: 'png-hash',
      widthPx: 1080,
      heightPx: 1350,
      aspectRatio: '4:5',
      source: null,
      piece: { format: '4:5', background: { color: '#1F4E79' } },
    });
    expect(out.offerBeats.map((b) => b.snapshot.name)).toEqual(['Arroz', 'Feijão']);
    expect(out.offerBeats[0]).toMatchObject({ source: 'typed', galleryImageId: G1 });
    expect(out.coverage).toHaveLength(6);
    expect(out.coverage.filter((c) => c.offerIndex === 1).map((c) => c.kind)).toEqual([
      'photo',
      'name',
      'price',
    ]);
  });

  it('region do corpo vence a janela do layout', async () => {
    const { service } = setup({ asset: pieceAsset });
    const region = { x: 0.5, y: 0.65, w: 0.4, h: 0.3 };
    expect((await service.resolve('u1', { ...generated, region } as never)).region).toEqual(region);
  });

  it('não relê a galeria nem o catálogo (D57)', async () => {
    const { service, gallery, products } = setup({ asset: pieceAsset });
    await service.resolve('u1', generated as never);
    expect(gallery.resolveItems).not.toHaveBeenCalled();
    expect(products.findOne).not.toHaveBeenCalled();
  });

  it('asset inexistente, de outro usuário ou sem descritor → 404 SPOT_GENERATED_ART_NOT_FOUND', async () => {
    for (const asset of [null, { id: U, metadata: { aspectRatio: '4:5' } }]) {
      const err = await fail(setup({ asset }).service.resolve('u1', generated as never));
      expect(err.getStatus()).toBe(404);
      expect(err.getResponse()).toMatchObject({ code: 'SPOT_GENERATED_ART_NOT_FOUND' });
    }
  });

  it('full_frame → 422 MODE_UNSUPPORTED; art_as_is → 422 CONTEXT_INVALID (nada lido)', async () => {
    const { service, art } = setup({ asset: pieceAsset });
    const mode = await fail(service.resolve('u1', { ...generated, mode: 'full_frame' } as never));
    expect(mode.code).toBe('SPOT_GENERATED_ART_MODE_UNSUPPORTED');
    expect(mode.details).toEqual({ mode: 'full_frame' });
    const ctx = await fail(
      service.resolve('u1', { ...generated, contextSource: 'art_as_is' } as never),
    );
    expect(ctx.code).toBe('SPOT_GENERATED_ART_CONTEXT_INVALID');
    expect(art.findOwned).not.toHaveBeenCalled();
  });
});

describe('SpotCreateSourceService — arte enviada', () => {
  const upload = { title: 't', kitId: U, artAssetId: U };

  it('oferta do catálogo segue como antes (contexto art_as_is por padrão)', async () => {
    const { service } = setup();
    const out = await service.resolve('u1', { ...upload, offers: [{ productId: P1 }] } as never);
    expect(out.contextSource).toBe('art_as_is');
    expect(out.offerBeats[0]).toMatchObject({ source: 'catalog', productId: P1 });
    expect(out.art.piece).toBeUndefined();
  });

  it('ofertas mistas mantêm a ordem do corpo e o índice original dos digitados', async () => {
    const { service, gallery } = setup();
    const offers = [
      { productId: P1 },
      { galleryImageId: G1, name: 'Arroz', price: '9.9', unit: 'kg' },
      { galleryImageId: G2, name: 'Feijão', price: '8' },
    ];
    const out = await service.resolve('u1', { ...upload, offers } as never);
    expect(out.offerBeats.map((b) => b.source)).toEqual(['catalog', 'typed', 'typed']);
    expect(out.offerBeats[1]).toMatchObject({
      galleryImageId: G1,
      snapshot: { name: 'Arroz', unit: 'kg', imageUrl: '/uploads/gallery/1.png' },
    });
    expect(gallery.resolveItems).toHaveBeenCalledWith(expect.any(Array), [1, 2]);
  });

  it('item digitado com sourceArt → 422 SPOT_OFFER_SOURCE_NOT_ALLOWED com itemIndex', async () => {
    const { service } = setup();
    const offers = [{ productId: P1 }, { galleryImageId: G1, name: 'Arroz', price: '9' }];
    const sourceArt = { kind: 'social', id: 'x' };
    const err = await fail(service.resolve('u1', { ...upload, sourceArt, offers } as never));
    expect(err.code).toBe('SPOT_OFFER_SOURCE_NOT_ALLOWED');
    expect(err.details).toEqual({ itemIndex: 1 });
  });

  it('arte inexistente → 422 SPOT_ART_NOT_FOUND', async () => {
    const { service } = setup({ asset: null });
    const err = await fail(
      service.resolve('u1', { ...upload, offers: [{ productId: P1 }] } as never),
    );
    expect(err.code).toBe('SPOT_ART_NOT_FOUND');
  });
});
