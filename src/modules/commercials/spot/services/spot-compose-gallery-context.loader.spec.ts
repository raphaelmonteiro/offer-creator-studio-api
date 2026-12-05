import {
  composeBlock,
  composeDescriptorFixture,
  COMPOSE_IDS,
  composeId,
} from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeOffersBlock } from '../domain/spot-compose-descriptor';
import {
  composeFixtureGalleryUrls,
  composeWorld,
  fakeGalleryUrl,
  USER,
} from './spot-compose-draft.testutil';
import { SpotComposeGalleryContextLoader } from './spot-compose-gallery-context.loader';

function loaderWorld() {
  const world = composeWorld();
  const loader = new SpotComposeGalleryContextLoader(world.dataSource);
  const load = async (document = composeDescriptorFixture()) =>
    (await loader.load({ userId: USER, document })).galleryUrls;
  return { world, load };
}

/** Um segundo bloco de ofertas, escondido, com um card de foto `imageId` (o descritor de teste só tem um bloco). */
function hiddenOffers(imageId: string): SpotComposeOffersBlock {
  const [template] = composeBlock(composeDescriptorFixture(), 'offers').cards;
  return {
    ...composeBlock(composeDescriptorFixture(), 'offers'),
    id: composeId(60),
    z: 9,
    visible: false,
    cards: [{ ...template, id: composeId(61), galleryImageId: imageId }],
  };
}

describe('SpotComposeGalleryContextLoader (D-28 da 60): as fotos dos cards da requisição', () => {
  it('uma chave por foto dos seis cards, com o url da galeria, em uma consulta só', async () => {
    const { world, load } = loaderWorld();

    const urls = await load();

    expect([...urls.keys()]).toEqual(Object.keys(composeFixtureGalleryUrls()));
    expect(urls.get(COMPOSE_IDS.image(3))).toBe(fakeGalleryUrl(COMPOSE_IDS.image(3)));
    expect(world.queries.gallery).toBe(1);
  });

  it('cards de dois blocos de ofertas, um escondido: as fotos dos dois entram', async () => {
    const { world, load } = loaderWorld();
    const extra = composeId(70);
    world.images.add(extra);
    const document = composeDescriptorFixture();
    document.blocks.push(hiddenOffers(extra));

    const urls = await load(document);

    expect(urls.size).toBe(7);
    expect(urls.get(extra)).toBe(fakeGalleryUrl(extra));
    expect(world.queries.gallery).toBe(1);
  });

  it('dois cards com a mesma foto: uma chave', async () => {
    const { load } = loaderWorld();
    const document = composeDescriptorFixture();
    const offers = composeBlock(document, 'offers');
    offers.cards[1].galleryImageId = offers.cards[0].galleryImageId;

    const urls = await load(document);

    expect(urls.size).toBe(5);
    expect(urls.has(COMPOSE_IDS.image(2))).toBe(false);
  });

  it('foto que sumiu da galeria: sem chave, nem null nem texto vazio', async () => {
    const { world, load } = loaderWorld();
    world.images.delete(COMPOSE_IDS.image(3));

    const urls = await load();

    expect(urls.has(COMPOSE_IDS.image(3))).toBe(false);
    expect([...urls.values()].every((url) => url.length > 0)).toBe(true);
    expect(urls.size).toBe(5);
  });

  it('peça sem card: mapa vazio e nenhuma consulta', async () => {
    const { world, load } = loaderWorld();
    const document = composeDescriptorFixture();
    composeBlock(document, 'offers').cards = [];

    const urls = await load(document);

    expect(urls.size).toBe(0);
    expect(world.queries.gallery).toBe(0);
  });
});
