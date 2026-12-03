import { HttpException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotCreateSourceService } from './spot-create-source.service';
import { SpotService } from './spot.service';

const USER = 'u1';
const KIT = '11111111-1111-4111-8111-111111111111';
const ASSET = '22222222-2222-4222-8222-222222222222';
const G1 = '33333333-3333-4333-8333-333333333333';

const piece = {
  layoutVersion: 1,
  background: { type: 'solid', color: '#1F4E79' },
  format: '9:16',
  client: null,
  items: [
    { galleryImageId: G1, imageUrl: '/uploads/g/1.png', name: 'Arroz', price: '24,90', unit: 'kg' },
  ],
};

function build(over: { asset?: unknown } = {}) {
  const saved: Array<Record<string, unknown>> = [];
  const bible = {
    id: 'b1',
    version: 2,
    masterViewAssetId: 'mv',
    voiceId: 'voz',
    voiceDelivery: null,
    lexicon: [],
    sheet: { subject: 'A 3D chef' },
  };
  const repos = new Map<unknown, unknown>([
    [McCharacterKit, { findOneBy: jest.fn().mockResolvedValue({ id: KIT, userId: USER }) }],
    [McCharacterBibleVersion, { findOne: jest.fn().mockResolvedValue(bible) }],
  ]);
  const manager = {
    create: (_e: unknown, row: Record<string, unknown>) => ({ ...row }),
    save: jest.fn(async (row: Record<string, unknown>) => {
      saved.push(row);
      return { id: `id-${saved.length}`, ...row };
    }),
  };
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  } as unknown as DataSource;
  const art = {
    findOwned: jest.fn(async () => {
      if ('asset' in over && !over.asset) throw new Error('404');
      return over.asset ?? { id: ASSET, contentHash: 'png', metadata: { piece } };
    }),
  };
  const gallery = { resolveItems: jest.fn() };
  const products = { findOne: jest.fn() };
  const source = new SpotCreateSourceService(
    art as never,
    { loadSource: jest.fn() } as never,
    products as never,
    gallery as never,
  );
  const commercials = {
    appendEvent: jest.fn(),
    assertRenderAvailable: jest.fn().mockResolvedValue(undefined),
  };
  const views = { spotView: jest.fn(async (spot, versions) => ({ spot, versions })) };
  const service = new SpotService(dataSource, commercials as never, source, views as never);
  return { service, saved, gallery, products, commercials };
}

const body = (over: Record<string, unknown> = {}) =>
  ({ title: 'Peça', kitId: KIT, generatedArt: { assetId: ASSET }, ...over }) as never;

describe('SpotService.create — peça montada', () => {
  beforeEach(() => {
    process.env.MC_FORMATS = 'spot';
    delete process.env.MC_SPOT_PREMIUM_ENABLED;
  });
  afterAll(() => {
    delete process.env.MC_FORMATS;
  });

  it('cria o rascunho v2: art generated, coverage layout confirmada, composite, sem chamada paga', async () => {
    const { service, saved, gallery, products } = build();
    await service.create(USER, body());
    const version = saved[1] as { schemaVersion: number; document: Record<string, any> };
    expect(version.schemaVersion).toBe(3);
    const doc = version.document;
    expect(doc.art).toMatchObject({
      kind: 'generated',
      assetId: ASSET,
      hash: 'png',
      aspectRatio: '9:16',
    });
    expect(doc.art.piece.itemBeatIds).toEqual([doc.beats[0].id]);
    expect(doc.contextSource).toBe('composite');
    expect(doc.mode).toBe('over_art');
    expect(doc.coverage).toMatchObject({ status: 'confirmed', source: 'layout' });
    expect(doc.beats[0]).toMatchObject({ source: 'typed', productId: null, galleryImageId: G1 });
    expect(doc.region.w).toBe(0.5);
    expect(gallery.resolveItems).not.toHaveBeenCalled();
    expect(products.findOne).not.toHaveBeenCalled();
  });

  it('spot v2 gravado grava mode over_art mesmo que o corpo não envie', async () => {
    const { service, saved } = build();
    await service.create(USER, body());
    expect(saved[0]).toMatchObject({ mode: 'over_art', tier: 'economico' });
  });

  it('clique duplo: cada POST confirmado cria um spot (D65, sem deduplicação)', async () => {
    const { service, saved } = build();
    await service.create(USER, body());
    await service.create(USER, body());
    expect(saved.filter((r) => 'document' in r)).toHaveLength(2);
  });

  it('peça inexistente → 404 e nada é gravado', async () => {
    const { service, saved } = build({ asset: null });
    const err = (await service.create(USER, body()).catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(404);
    expect(err.getResponse()).toMatchObject({ code: 'SPOT_GENERATED_ART_NOT_FOUND' });
    expect(saved).toHaveLength(0);
  });

  it('art_as_is e full_frame → 422 e nada é gravado', async () => {
    const { service, saved } = build();
    process.env.MC_SPOT_PREMIUM_ENABLED = 'true';
    for (const [over, code] of [
      [{ contextSource: 'art_as_is' }, 'SPOT_GENERATED_ART_CONTEXT_INVALID'],
      [{ mode: 'full_frame', tier: 'premium' }, 'SPOT_GENERATED_ART_MODE_UNSUPPORTED'],
    ] as const) {
      const err = (await service.create(USER, body(over)).catch((e) => e)) as HttpException;
      expect(err.getStatus()).toBe(422);
      expect(err.getResponse()).toMatchObject({ code });
    }
    expect(saved).toHaveLength(0);
  });

  it('spot fora de MC_FORMATS → 422 FORMAT_NOT_ENABLED', async () => {
    process.env.MC_FORMATS = '';
    const { service } = build();
    const err = (await service.create(USER, body()).catch((e) => e)) as HttpException;
    expect(err.getResponse()).toMatchObject({ code: 'FORMAT_NOT_ENABLED' });
  });
});
