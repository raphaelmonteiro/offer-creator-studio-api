import {
  composeBlock,
  composeDescriptorFixture,
  COMPOSE_IDS,
} from '../domain/spot-compose-descriptor.testutil';
import { fakeGalleryUrl } from './spot-compose-draft.testutil';
import { SpotComposeGalleryRefCheck } from './spot-compose-gallery-ref.check';

const allUrls = () =>
  new Map(
    [1, 2, 3, 4, 5, 6].map((n) => [COMPOSE_IDS.image(n), fakeGalleryUrl(COMPOSE_IDS.image(n))]),
  );

const check = (galleryUrls: Map<string, string>) =>
  new SpotComposeGalleryRefCheck().check({
    document: composeDescriptorFixture(),
    loaded: { client: null, galleryUrls },
  });

describe('SpotComposeGalleryRefCheck: lê o mapa do carregador, sem consulta própria', () => {
  it('todas as fotos no mapa: nenhuma referência falta', async () => {
    expect(await check(allUrls())).toEqual([]);
  });

  it('a foto fora do mapa volta como gallery_image com o card em elementId e a mensagem do 404', async () => {
    const urls = allUrls();
    urls.delete(COMPOSE_IDS.image(3));
    const offers = composeBlock(composeDescriptorFixture(), 'offers');

    expect(await check(urls)).toEqual([
      {
        kind: 'gallery_image',
        id: COMPOSE_IDS.image(3),
        blockId: offers.id,
        elementId: COMPOSE_IDS.card(3),
        notFound: {
          code: 'SPOT_GALLERY_IMAGE_NOT_FOUND',
          message: 'A foto de "Frango Assado" não está mais na galeria.',
        },
      },
    ]);
  });
});
