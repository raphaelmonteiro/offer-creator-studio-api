import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { VoiceCatalogEntry } from '../../../../shared/voice/voice-catalog.entity';
import { GalleryImage } from '../../../gallery/entities/gallery-image.entity';
import {
  composeBlock,
  composeDescriptorFixture,
  COMPOSE_IDS,
} from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { COMPOSED_ASSETS, composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { composeFixtureGalleryUrls, galleryRepository } from './spot-compose-draft.testutil';
import { spotDocFixture } from './spot-ops.fixture';
import { SpotViewService } from './spot-view.service';
import { matchesWhere } from './typeorm-where.testutil';

const OWNER = 'u1';
const SPOT = 's1';
const DRAFT = '00000000-0000-4000-8000-0000000000d1';
const BACK_URL = '/uploads/commercials/art/u1/compose-back-a1.png';
const FLAT_V2 = '00000000-0000-4000-8000-0000000000a2';
const AI_IMAGE = '00000000-0000-4000-8000-0000000000b1';
const BACKGROUND_URL = '/uploads/commercials/spot-compose/d1/sol-verde.png';

type Row = Record<string, unknown>;

/** A peça do "Montar a peça agora" (o que a vista de `generated` devolve em `art.piece`). */
const PIECE = {
  layoutVersion: 1,
  background: { type: 'solid', color: '#1F4E79' },
  format: '4:5',
  client: null,
  itemBeatIds: [],
};

interface World {
  drafts?: Row[];
  generations?: Row[];
  /** Os ids de foto que existem na galeria (por padrão, as seis do descritor de teste). */
  images?: string[];
}

/** O `DataSource` simulado com o spot do usuário, os assets da arte e, por opção, os rascunhos e as gerações de fundo. */
function setup(world: World = {}) {
  const generations = world.generations ?? [];
  const backgroundFind = jest.fn(
    async (where: Row) => generations.find((row) => matchesWhere(row, where)) ?? null,
  );
  const drafts = world.drafts ?? [{ id: DRAFT, userId: OWNER }];
  const images = new Set(world.images ?? Object.keys(composeFixtureGalleryUrls()));
  let galleryQueries = 0;
  const repos = new Map<unknown, unknown>([
    [McSpot, { findOneByOrFail: async () => ({ id: SPOT, userId: OWNER }) }],
    [
      McSpotComposeDraft,
      { findOneBy: async (where: Row) => drafts.find((row) => matchesWhere(row, where)) ?? null },
    ],
    [McSpotComposeBackground, { findOneBy: backgroundFind }],
    [GalleryImage, galleryRepository(images, () => galleryQueries++)],
    [McSpotCandidate, { findBy: async () => [] }],
    [VoiceCatalogEntry, { findOneBy: async () => null }],
    [
      AnimationAsset,
      {
        findBy: async () => [
          { id: COMPOSED_ASSETS.backAssetId, fileUrl: BACK_URL },
          { id: FLAT_V2, fileUrl: '/uploads/commercials/art/u1/compose-flat-a2.png' },
        ],
      },
    ],
  ]);
  const dataSource = {
    getRepository: (entity: unknown) => repos.get(entity),
  } as unknown as DataSource;
  return {
    view: new SpotViewService(dataSource),
    backgroundFind,
    galleryQueries: () => galleryQueries,
  };
}

const withAiBackground = (): SpotComposeDescriptor => {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'background').fill = { kind: 'ai', imageId: AI_IMAGE };
  return descriptor;
};

const generation = (over: Row = {}): Row => ({
  id: AI_IMAGE,
  draftId: DRAFT,
  userId: OWNER,
  status: 'ready',
  imageUrl: BACKGROUND_URL,
  ...over,
});

describe('SpotViewService: vista do spot composto (62, 1.18)', () => {
  it('Grade com fundo sólido: art.composed traz draftId, draftAvailable, o descritor congelado, flatUrl, backgroundUrl nulo e a estimativa; art.url segue o plano de trás', async () => {
    const descriptor = composeDescriptorFixture();

    const { art } = await setup().view.documentView(composedSpotDocument(descriptor), SPOT);

    expect(art.url).toBe(BACK_URL);
    expect(art.composed).toEqual({
      draftId: DRAFT,
      draftAvailable: true,
      descriptor,
      galleryImageUrls: composeFixtureGalleryUrls(),
      flatUrl: BACK_URL,
      backgroundUrl: null,
      estimate: { usd: 2.44, durationS: 24 },
    });
  });

  it('sem ids de asset nem descriptorHash em nenhum lugar da vista', async () => {
    const view = await setup().view.documentView(composedSpotDocument(), SPOT);

    const json = JSON.stringify(view);
    for (const secret of [
      COMPOSED_ASSETS.backAssetId,
      'descriptorHash',
      'foregroundAssetId',
      'flatAssetId',
      '"assetId"',
    ]) {
      expect(json).not.toContain(secret);
    }
  });

  it('fundo gerado em uso, com o rascunho: backgroundUrl é a imagem da geração pronta do rascunho do dono', async () => {
    const world = setup({ generations: [generation()] });

    const { art } = await world.view.documentView(composedSpotDocument(withAiBackground()), SPOT);

    expect(art.composed.backgroundUrl).toBe(BACKGROUND_URL);
    expect(world.backgroundFind).toHaveBeenCalledWith({
      id: AI_IMAGE,
      draftId: DRAFT,
      userId: OWNER,
      status: 'ready',
    });
  });

  it('geração que não está pronta, ou de outro rascunho: backgroundUrl nulo', async () => {
    const generating = setup({
      generations: [generation({ status: 'generating', imageUrl: null })],
    });
    const foreign = setup({ generations: [generation({ draftId: 'outro' })] });

    const [a, b] = [
      await generating.view.documentView(composedSpotDocument(withAiBackground()), SPOT),
      await foreign.view.documentView(composedSpotDocument(withAiBackground()), SPOT),
    ];

    expect([a.art.composed.backgroundUrl, b.art.composed.backgroundUrl]).toEqual([null, null]);
  });

  it('rascunho apagado: draftAvailable falso e backgroundUrl nulo sem nem consultar a geração; descritor, flatUrl e estimativa continuam', async () => {
    const descriptor = withAiBackground();
    const world = setup({ drafts: [], generations: [generation()] });

    const { art } = await world.view.documentView(composedSpotDocument(descriptor), SPOT);

    expect(art.composed).toEqual({
      draftId: DRAFT,
      draftAvailable: false,
      descriptor,
      galleryImageUrls: composeFixtureGalleryUrls(),
      flatUrl: BACK_URL,
      backgroundUrl: null,
      estimate: { usd: 2.44, durationS: 24 },
    });
    expect(world.backgroundFind).not.toHaveBeenCalled();
  });

  it('rascunho de outro usuário vale como apagado (a mesma leitura de dono do GET /drafts/:id)', async () => {
    const world = setup({ drafts: [{ id: DRAFT, userId: 'outro' }] });

    const { art } = await world.view.documentView(composedSpotDocument(), SPOT);

    expect(art.composed.draftAvailable).toBe(false);
  });

  it('versão nova do preço mudado: o descritor traz o preço novo e flatUrl é a arte achatada nova', async () => {
    const next = composeDescriptorFixture();
    composeBlock(next, 'offers').cards[1].price = '3,99';
    const document = composedSpotDocument(next, {
      art: { ...COMPOSED_ASSETS, flatAssetId: FLAT_V2 },
    });

    const { art } = await setup().view.documentView(document, SPOT);

    expect(composeBlock(art.composed.descriptor, 'offers').cards[1].price).toBe('3,99');
    expect(art.composed.flatUrl).toBe('/uploads/commercials/art/u1/compose-flat-a2.png');
  });

  it('versionView entrega a vista do spot da versão (o spotId chega ao dono do rascunho)', async () => {
    const version = {
      id: 'v1',
      spotId: SPOT,
      version: 1,
      origin: 'create',
      status: 'draft',
      document: composedSpotDocument(),
      rounds: 0,
      ownCredits: 0,
      accumulatedCredits: 0,
      failure: null,
      chosenCandidateId: null,
      vetoCount: 0,
      createdAt: new Date('2026-12-04T10:00:00Z'),
      finalizedAt: null,
    } as unknown as McSpotVersion;

    const view = await setup().view.versionView(version);

    expect(view.document.art.composed.draftAvailable).toBe(true);
  });

  describe('galleryImageUrls (62, 1.20, D-31)', () => {
    it('Grade com seis fotos: uma chave por foto com o url da galeria, em uma consulta, e o descritor sem endereço', async () => {
      const descriptor = composeDescriptorFixture();
      const world = setup();

      const { art } = await world.view.documentView(composedSpotDocument(descriptor), SPOT);

      expect(art.composed.galleryImageUrls).toStrictEqual(composeFixtureGalleryUrls());
      expect(art.composed.descriptor).toEqual(descriptor);
      expect(JSON.stringify(art.composed.descriptor)).not.toContain('http://cdn');
      expect(world.galleryQueries()).toBe(1);
    });

    it('foto que saiu da galeria: a vista responde, sem a chave dela (nem null nem texto vazio) e com as dos outros', async () => {
      const gone = COMPOSE_IDS.image(3);
      const world = setup({
        images: Object.keys(composeFixtureGalleryUrls()).filter((id) => id !== gone),
      });

      const { art } = await world.view.documentView(composedSpotDocument(), SPOT);

      const { [gone]: removed, ...others } = composeFixtureGalleryUrls();
      expect(removed).toBeDefined();
      expect(art.composed.galleryImageUrls).toStrictEqual(others);
    });

    it('dois cards com a mesma foto: uma chave; bloco de ofertas escondido: as fotos dele entram', async () => {
      const descriptor = composeDescriptorFixture();
      const offers = composeBlock(descriptor, 'offers');
      offers.cards[1].galleryImageId = offers.cards[0].galleryImageId;
      offers.visible = false;

      const { art } = await setup().view.documentView(composedSpotDocument(descriptor), SPOT);

      expect(Object.keys(art.composed.galleryImageUrls)).toEqual(
        [1, 3, 4, 5, 6].map((n) => COMPOSE_IDS.image(n)),
      );
    });

    it('peça sem card: {} e nenhuma consulta da galeria', async () => {
      const descriptor = composeDescriptorFixture();
      composeBlock(descriptor, 'offers').cards = [];
      const world = setup();

      const { art } = await world.view.documentView(composedSpotDocument(descriptor), SPOT);

      expect(art.composed.galleryImageUrls).toStrictEqual({});
      expect(world.galleryQueries()).toBe(0);
    });
  });

  it.each([
    ['Enviar arquivo', {}, ['aspectRatio', 'heightPx', 'kind', 'sourceArt', 'url', 'widthPx']],
    [
      'Arte do Chroma',
      { kind: 'chroma' },
      ['aspectRatio', 'heightPx', 'kind', 'sourceArt', 'url', 'widthPx'],
    ],
    [
      'Montar a peça agora',
      { kind: 'generated', piece: PIECE },
      ['aspectRatio', 'heightPx', 'kind', 'piece', 'sourceArt', 'url', 'widthPx'],
    ],
  ])('%s: a vista de art tem as chaves de hoje, sem composed', async (_mode, art, keys) => {
    const raw = spotDocFixture();
    raw.art = { ...raw.art, ...art };

    const world = setup();

    const view = await world.view.documentView(raw, SPOT);

    expect(Object.keys(view.art).sort()).toEqual(keys);
    expect(world.galleryQueries()).toBe(0);
  });
});
