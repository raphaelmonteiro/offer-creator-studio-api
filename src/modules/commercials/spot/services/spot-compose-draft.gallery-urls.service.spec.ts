import { randomUUID } from 'crypto';
import {
  composeBlock,
  composeDescriptorFixture,
  COMPOSE_IDS,
} from '../domain/spot-compose-descriptor.testutil';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { saveBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import {
  composeFixtureGalleryUrls,
  composeWorld,
  httpFailure,
  USER,
} from './spot-compose-draft.testutil';

const ALL_URLS = composeFixtureGalleryUrls();

const createDto = (over: Record<string, unknown> = {}) =>
  ({
    creationKey: randomUUID(),
    document: asDescriptorDto(composeDescriptorFixture()),
    ...over,
  }) as CreateSpotComposeDraftDto;

describe('galleryImageUrls no estado do rascunho (D-28 da 60)', () => {
  it('criar (201) e repetir a creationKey (200): as seis fotos, e `document` igual ao guardado', async () => {
    const world = composeWorld();
    const dto = createDto();

    const first = await world.service.create(USER, dto, world.config);
    const firstQueries = world.queries.gallery;
    world.queries.gallery = 0;
    const again = await world.service.create(USER, dto, world.config);

    expect([first.created, again.created]).toEqual([true, false]);
    expect(first.state.galleryImageUrls).toStrictEqual(ALL_URLS);
    expect(again.state.galleryImageUrls).toStrictEqual(ALL_URLS);
    expect(first.state.draft.document).toStrictEqual(composeDescriptorFixture());
    expect([firstQueries, world.queries.gallery]).toEqual([1, 1]);
  });

  it('ler: as seis fotos, em uma consulta da galeria', async () => {
    const { service, queries, id, config } = await worldWithDraft();
    queries.gallery = 0;

    const state = await service.get(USER, id, config);

    expect(state.galleryImageUrls).toStrictEqual(ALL_URLS);
    expect(queries.gallery).toBe(1);
  });

  it('salvar (replayed falso) e reenviar o mesmo mutationId (replayed verdadeiro): as fotos do corpo, uma consulta cada', async () => {
    const { saver, queries, id, config } = await worldWithDraft();
    const body = saveBody();
    queries.gallery = 0;

    const saved = await saver.save(USER, id, body, config);
    const savedQueries = queries.gallery;
    queries.gallery = 0;
    const replay = await saver.save(USER, id, body, config);

    expect([saved.replayed, replay.replayed]).toEqual([false, true]);
    expect(saved.galleryImageUrls).toStrictEqual(ALL_URLS);
    expect(replay.galleryImageUrls).toStrictEqual(ALL_URLS);
    expect(saved.draft.document).toStrictEqual(composeDescriptorFixture());
    expect([savedQueries, queries.gallery]).toEqual([1, 1]);
  });

  it('salvar sem um card: o endereço da foto dele sai do mapa (as chaves seguem o `document` da resposta)', async () => {
    const { saver, id, config } = await worldWithDraft();
    const body = saveBody({}, (document) => {
      composeBlock(document, 'offers').cards.splice(5, 1);
    });

    const saved = await saver.save(USER, id, body, config);

    expect(Object.keys(saved.galleryImageUrls)).toEqual(
      [1, 2, 3, 4, 5].map((n) => COMPOSE_IDS.image(n)),
    );
  });

  it('dois cards com a mesma foto: uma chave só', async () => {
    const { service, row, id, config } = await worldWithDraft();
    const [first, second] = composeBlock(row.document, 'offers').cards;
    second.galleryImageId = first.galleryImageId;

    const state = await service.get(USER, id, config);

    expect(Object.keys(state.galleryImageUrls)).toEqual(
      [1, 3, 4, 5, 6].map((n) => COMPOSE_IDS.image(n)),
    );
  });

  it('peça nova sem document: {} e nenhuma consulta da galeria', async () => {
    const world = composeWorld();

    const { state } = await world.service.create(
      USER,
      { creationKey: randomUUID() } as CreateSpotComposeDraftDto,
      world.config,
    );

    expect(state.galleryImageUrls).toStrictEqual({});
    expect(world.queries.gallery).toBe(0);
  });

  it('foto que sumiu: a leitura segue 200 sem a chave dela, com a pendência; o PUT com o mesmo document é 404', async () => {
    const { service, saver, images, id, config } = await worldWithDraft();
    images.delete(COMPOSE_IDS.image(3));

    const state = await service.get(USER, id, config);
    const refused = await httpFailure(saver.save(USER, id, saveBody(), config));

    const { [COMPOSE_IDS.image(3)]: gone, ...others } = ALL_URLS;
    expect(gone).toBeDefined();
    expect(state.galleryImageUrls).toStrictEqual(others);
    expect(state.issues.map((issue) => issue.code)).toContain('SPOT_COMPOSE_IMAGE_GONE');
    expect(refused.status).toBe(404);
    expect(refused.body.code).toBe('SPOT_GALLERY_IMAGE_NOT_FOUND');
  });

  it('bloco de ofertas escondido: as fotos dos cards dele entram', async () => {
    const { service, row, id, config } = await worldWithDraft();
    composeBlock(row.document, 'offers').visible = false;

    const state = await service.get(USER, id, config);

    expect(state.galleryImageUrls).toStrictEqual(ALL_URLS);
  });
});
