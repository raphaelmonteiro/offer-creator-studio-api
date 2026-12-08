import { HttpException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProductsService } from '../../../products/products.service';
import { CommercialsService } from '../../commercials.service';
import { realCommercialsReading } from '../../render-gate.testutil';
import { renderHeartbeat } from '../../../../shared/ffmpeg/render-heartbeat.testutil';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McArtService } from '../../services/mc-art.service';
import { McFromArtService } from '../../services/mc-from-art.service';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotCreateSourceService } from './spot-create-source.service';
import { SpotGalleryItemsService } from './spot-gallery-items.service';
import { SpotService } from './spot.service';
import { SpotViewService } from './spot-view.service';

const USER = 'u1';
const KIT = '11111111-1111-4111-8111-111111111111';
const ART = '22222222-2222-4222-8222-222222222222';
const P1 = '33333333-3333-4333-8333-333333333333';

const dto = (over: Record<string, unknown> = {}) =>
  ({
    title: 'Ofertas',
    artAssetId: ART,
    kitId: KIT,
    offers: [{ productId: P1 }],
    ...over,
  }) as never;

function build(opts: { kit?: unknown; bible?: unknown; commercials?: CommercialsService } = {}) {
  const saved: Array<{ entity: unknown; row: Record<string, unknown> }> = [];
  const kit = 'kit' in opts ? opts.kit : { id: KIT, userId: USER, source: 'mascot' };
  const bible =
    'bible' in opts
      ? opts.bible
      : {
          id: 'b1',
          version: 2,
          masterViewAssetId: 'mv',
          voiceId: 'voz',
          voiceDelivery: null,
          lexicon: [],
          sheet: { subject: 'A 3D chef' },
        };
  const repos = new Map<unknown, unknown>([
    [McCharacterKit, { findOneBy: jest.fn().mockResolvedValue(kit) }],
    [
      McCharacterBibleVersion,
      {
        findOneBy: jest.fn().mockResolvedValue(bible),
        findOne: jest.fn().mockResolvedValue(bible),
      },
    ],
  ]);
  const manager = {
    create: (_e: unknown, row: Record<string, unknown>) => ({ ...row }),
    save: jest.fn(async (row: Record<string, unknown>) => {
      saved.push({ entity: row, row });
      return { id: `id-${saved.length}`, createdAt: new Date(), updatedAt: new Date(), ...row };
    }),
  };
  const dataSource = {
    getRepository: (entity: unknown) => repos.get(entity),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  } as unknown as DataSource;
  const commercials =
    opts.commercials ??
    ({
      appendEvent: jest.fn(),
      assertRenderAvailable: jest.fn().mockResolvedValue(undefined),
    } as unknown as CommercialsService);
  const art = {
    findOwned: jest.fn().mockResolvedValue({
      id: ART,
      width: 1080,
      height: 1350,
      contentHash: 'h',
      metadata: { aspectRatio: '4:5' },
    }),
  } as unknown as McArtService;
  const fromArt = { loadSource: jest.fn() } as unknown as McFromArtService;
  const products = {
    findOne: jest.fn().mockResolvedValue({ id: P1, name: 'Arroz', price: 24.9 }),
  } as unknown as ProductsService;
  const views = { spotView: jest.fn(async (spot, versions) => ({ spot, versions })) };
  const gallery = {
    resolveItems: jest.fn(async (items: Array<Record<string, string>>, indexes: number[]) =>
      items.map((i, p) => ({
        galleryImageId: i.galleryImageId,
        name: i.name,
        price: i.price.replace('.', ','),
        unit: i.unit ?? null,
        imageUrl: `/uploads/gallery/${indexes[p]}.png`,
      })),
    ),
  };
  const source = new SpotCreateSourceService(
    art,
    fromArt,
    products,
    gallery as unknown as SpotGalleryItemsService,
  );
  const service = new SpotService(
    dataSource,
    commercials,
    source,
    views as unknown as SpotViewService,
  );
  return { service, saved, art, products, repos, commercials, views, gallery };
}

const codeOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: HttpException) => ({ status: err.getStatus(), ...(err.getResponse() as object) }),
  );

describe('SpotService.create', () => {
  const prev = { ...process.env };
  beforeEach(() => {
    process.env.MC_FORMATS = 'spot';
    delete process.env.MC_SPOT_PREMIUM_ENABLED;
  });
  afterAll(() => {
    process.env = prev;
  });

  it('worker sem o Remotion: 422 RENDER_UNAVAILABLE antes de qualquer consulta ao kit ou ao catálogo', async () => {
    const commercials = realCommercialsReading(
      renderHeartbeat({ remotion: '@remotion/bundler: não encontrado' }),
    );
    const { service, saved, repos, products, art } = build({ commercials });
    const refused = await codeOf(service.create(USER, dto()));
    expect(refused).toMatchObject({
      status: 422,
      code: 'RENDER_UNAVAILABLE',
      details: { format: 'spot', missing: ['remotion'] },
    });
    expect(saved).toEqual([]);
    const kits = repos.get(McCharacterKit) as { findOneBy: jest.Mock };
    expect(kits.findOneBy).not.toHaveBeenCalled();
    expect(products.findOne).not.toHaveBeenCalled();
    expect((art as unknown as { findOwned: jest.Mock }).findOwned).not.toHaveBeenCalled();
  });

  it('cria o rascunho: spot + versão 1 (schemaVersion 3, personagem@versão) e evento, sem chamada paga', async () => {
    const { service, saved, commercials } = build();
    await service.create(USER, dto({ opening: 'Olá!' }));
    const spot = saved[0].row;
    const version = saved[1].row as { document: { beats: unknown[]; character: unknown } };
    expect(spot).toMatchObject({
      userId: USER,
      kitId: KIT,
      bibleVersion: 2,
      tier: 'economico',
      mode: 'over_art',
      status: 'draft',
    });
    expect(version).toMatchObject({
      version: 1,
      origin: 'create',
      status: 'draft',
      schemaVersion: 3,
    });
    expect(version.document.beats).toHaveLength(2);
    expect(version.document.character).toMatchObject({ bibleVersion: 2, voiceId: 'voz' });
    expect(commercials.appendEvent).toHaveBeenCalledTimes(1);
  });

  it('spot fora de MC_FORMATS → 422 FORMAT_NOT_ENABLED sem ler kit nem catálogo', async () => {
    process.env.MC_FORMATS = '';
    const { service, products, repos } = build();
    expect(await codeOf(service.create(USER, dto()))).toMatchObject({
      status: 422,
      code: 'FORMAT_NOT_ENABLED',
      details: { format: 'spot' },
    });
    expect(products.findOne).not.toHaveBeenCalled();
    expect(
      (repos.get(McCharacterKit) as { findOneBy: jest.Mock }).findOneBy,
    ).not.toHaveBeenCalled();
  });

  it.each([0, 7])('%i ofertas → 422 SPOT_OFFER_COUNT_INVALID', async (n) => {
    const { service } = build();
    const offers = Array.from({ length: n }, () => ({ productId: P1 }));
    expect(await codeOf(service.create(USER, dto({ offers })))).toMatchObject({
      status: 422,
      code: 'SPOT_OFFER_COUNT_INVALID',
    });
  });

  it('kit de outro usuário ou inexistente → 404 BIBLE_NOT_FOUND (igual)', async () => {
    for (const kit of [null, { id: KIT, userId: 'outro', source: 'mascot' }]) {
      const { service } = build({ kit });
      expect(await codeOf(service.create(USER, dto()))).toMatchObject({
        status: 404,
        code: 'BIBLE_NOT_FOUND',
        message: 'Personagem não encontrado.',
      });
    }
  });

  it('personagem sem versão aprovada → 422 BIBLE_NOT_APPROVED', async () => {
    const { service } = build({ bible: null });
    expect(await codeOf(service.create(USER, dto()))).toMatchObject({
      status: 422,
      code: 'BIBLE_NOT_APPROVED',
      details: { kitId: KIT },
    });
  });

  it('premium desligado → SPOT_TIER_UNAVAILABLE; quadro cheio no econômico → SPOT_MODE_UNAVAILABLE_FOR_ENGINE', async () => {
    const { service, products } = build();
    expect(await codeOf(service.create(USER, dto({ tier: 'premium' })))).toMatchObject({
      status: 422,
      code: 'SPOT_TIER_UNAVAILABLE',
    });
    expect(await codeOf(service.create(USER, dto({ mode: 'full_frame' })))).toMatchObject({
      status: 422,
      code: 'SPOT_MODE_UNAVAILABLE_FOR_ENGINE',
    });
    expect(products.findOne).not.toHaveBeenCalled();
  });

  it('premium ligado aceita quadro cheio', async () => {
    process.env.MC_SPOT_PREMIUM_ENABLED = 'true';
    const { service, saved } = build();
    await service.create(USER, dto({ tier: 'premium', mode: 'full_frame' }));
    expect(saved[0].row).toMatchObject({ tier: 'premium', mode: 'full_frame' });
  });

  it('arte inexistente/de outro usuário → 422 SPOT_ART_NOT_FOUND; produto inexistente → 422 com productId', async () => {
    const a = build();
    (a.art.findOwned as jest.Mock).mockRejectedValue(new NotFoundException());
    expect(await codeOf(a.service.create(USER, dto()))).toMatchObject({
      status: 422,
      code: 'SPOT_ART_NOT_FOUND',
    });
    const b = build();
    (b.products.findOne as jest.Mock).mockRejectedValue(new NotFoundException());
    expect(await codeOf(b.service.create(USER, dto()))).toMatchObject({
      status: 422,
      code: 'SPOT_OFFER_PRODUCT_NOT_FOUND',
      details: { productId: P1 },
    });
  });

  it('preço na abertura → 422 SPOT_TEXT_HAS_PRICE e nada é gravado', async () => {
    const { service, saved } = build();
    expect(
      await codeOf(service.create(USER, dto({ closing: 'Tudo por R$ 9,99 hoje' }))),
    ).toMatchObject({
      status: 422,
      code: 'SPOT_TEXT_HAS_PRICE',
    });
    expect(saved).toHaveLength(0);
  });
});

describe('SpotService leitura', () => {
  function readService(spot: unknown, version: unknown) {
    const spots = {
      findOneBy: jest.fn(async ({ userId }: { userId: string }) => (userId === USER ? spot : null)),
      findAndCount: jest.fn().mockResolvedValue([[], 45]),
    };
    const versions = {
      findOneBy: jest.fn().mockResolvedValue(version),
      find: jest.fn().mockResolvedValue([]),
      findBy: jest.fn().mockResolvedValue([]),
    };
    const dataSource = {
      getRepository: (e: unknown) => (e === McSpot ? spots : versions),
    } as unknown as DataSource;
    const views = {
      spotView: jest.fn(),
      versionView: jest.fn(),
      summaries: jest.fn().mockResolvedValue([]),
    };
    const service = new SpotService(dataSource, {} as never, {} as never, views as never);
    return { service, spots, versions, views };
  }

  it('spot de outro usuário e inexistente respondem igual: 404 SPOT_NOT_FOUND', async () => {
    const { service } = readService({ id: 's', userId: 'outro' }, null);
    expect(await codeOf(service.get('outro-usuario', 's'))).toMatchObject({
      status: 404,
      code: 'SPOT_NOT_FOUND',
    });
    expect(await codeOf(service.getVersion('outro-usuario', 's', 1))).toMatchObject({
      status: 404,
      code: 'SPOT_NOT_FOUND',
    });
  });

  it('versão inexistente → 404 SPOT_VERSION_NOT_FOUND', async () => {
    const { service } = readService({ id: 's', userId: USER }, null);
    expect(await codeOf(service.getVersion(USER, 's', 9))).toMatchObject({
      status: 404,
      code: 'SPOT_VERSION_NOT_FOUND',
    });
  });

  it('lista com paginação {page, limit, total, totalPages} e recusa status desconhecido (400)', async () => {
    const { service, spots } = readService({}, null);
    const out = await service.list(USER, { page: 2, limit: 20, status: 'draft' });
    expect(out.pagination).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
    expect(spots.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: USER, status: 'draft' }, skip: 20, take: 20 }),
    );
    expect(await codeOf(service.list(USER, { status: 'xyz' }))).toMatchObject({ status: 400 });
    expect(McSpotVersion).toBeDefined();
  });
});
