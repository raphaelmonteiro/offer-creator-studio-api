import type { FlyerProItemsPage } from '../services/flyer-pro-items.service';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  envelope,
  newItemPayload,
  savePayload,
  useDocumentsE2e,
} from '../testing/flyer-pro-documents.e2e.testutil';
import { PHOTO, PHOTO_GROUP } from '../testing/flyer-pro-photo-group.testutil';
import { photoMeasure } from '../testing/flyer-pro-photo-measure.testutil';
import type { FlyerProSaveView } from '../views/flyer-pro-save.view';

/**
 * e2e da change 71 sobre o harness da 05: `imageMeasure` no `PATCH` e nas duas leituras, com o SQL real (coluna `jsonb`,
 * repetição por `mutationId`). A forma da medida está no unitário de `isPhotoMeasure` (L-19).
 */
describeIfE2eDb('a medida da foto no item (e2e)', () => {
  const { h, url, newDocument, open, patch } = useDocumentsE2e({ scenes: false });
  const measure = photoMeasure({ galleryImageId: PHOTO });

  const saved = (response: { body: unknown }) => envelope<FlyerProSaveView>(response).data;
  const upsert = (revision: number, item: object) =>
    savePayload(revision, { items: { upsert: [item] } });
  /** A medida do único item nas duas leituras: a abertura e a lista de itens. */
  const readBoth = async (documentId: string) => {
    const page = envelope<FlyerProItemsPage>(await h.get(`${url}/${documentId}/items`)).data;
    return [(await open(documentId)).items[0].imageMeasure, page.items[0].imageMeasure];
  };
  /** Um encarte com um item com foto e a medida dela. */
  const withMeasure = async () => {
    const { id } = await newDocument();
    const item = newItemPayload({ ...PHOTO_GROUP, imageMeasure: measure });
    await patch(id, upsert(0, item)).expect(200);
    return { id, itemId: item.id };
  };

  it('grava a medida com o item e a devolve na resposta e nas duas leituras', async () => {
    const { id } = await newDocument();

    const response = await patch(
      id,
      upsert(0, newItemPayload({ ...PHOTO_GROUP, imageMeasure: measure })),
    );

    expect(response.status).toBe(200);
    expect(saved(response).items[0].imageMeasure).toEqual(measure);
    expect(await readBoth(id)).toEqual([measure, measure]);
  });

  it('mandada sozinha, grava sem mexer na foto; ausente, fica; null apaga', async () => {
    const { id } = await newDocument();
    const item = newItemPayload(PHOTO_GROUP);
    const before = saved(await patch(id, upsert(0, item))).items[0];

    const alone = saved(await patch(id, upsert(1, { id: item.id, imageMeasure: measure })));

    expect(alone.items[0]).toEqual({
      ...before,
      imageMeasure: measure,
      updatedAt: alone.items[0].updatedAt,
    });

    await patch(id, upsert(2, { id: item.id, name: 'ABACATE AVOCADO' })).expect(200);
    expect(await readBoth(id)).toEqual([measure, measure]);

    await patch(id, upsert(3, { id: item.id, imageMeasure: null })).expect(200);
    expect(await readBoth(id)).toEqual([null, null]);
  });

  it('item novo sem o campo ou com null é lido com null', async () => {
    const { id } = await newDocument();
    const absent = newItemPayload();
    const nulled = newItemPayload({ position: 1, imageMeasure: null });

    await patch(id, savePayload(0, { items: { upsert: [absent, nulled] } })).expect(200);

    expect((await open(id)).items.map((item) => item.imageMeasure)).toEqual([null, null]);
  });

  it('medida fora da forma: 422 com IMAGE_MEASURE_INVALID, e nada é gravado', async () => {
    const { id, itemId } = await withMeasure();

    const response = await patch(
      id,
      upsert(1, {
        id: itemId,
        name: 'OUTRO NOME',
        imageMeasure: { ...measure, box: { x: 0, y: 0, w: 0, h: 1 } },
      }),
    );

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('FLYER_PRO_ITEM_INVALID');
    expect(response.body.error.issues).toEqual([
      { itemId, field: 'imageMeasure', code: 'IMAGE_MEASURE_INVALID' },
    ]);
    const stored = await open(id);
    expect(stored.revision).toBe(1);
    expect(stored.items[0]).toMatchObject({ name: 'ABACATE', imageMeasure: measure });
  });

  it('o mesmo PATCH repetido (mesmo mutationId, com null) responde 200 e soma a revisão uma vez só', async () => {
    const { id, itemId } = await withMeasure();
    const body = upsert(1, { id: itemId, imageMeasure: null });

    const first = saved(await patch(id, body));
    const again = await patch(id, body);

    expect(again.status).toBe(200);
    expect([first.revision, saved(again).revision, saved(again).replayed]).toEqual([2, 2, true]);
    expect(await readBoth(id)).toEqual([null, null]);
  });

  it('aba antiga troca a foto com os cinco campos, sem a medida: é aceito e a medida antiga fica', async () => {
    const { id, itemId } = await withMeasure();

    const response = await patch(
      id,
      upsert(1, {
        id: itemId,
        ...PHOTO_GROUP,
        galleryImageId: '1798958c-04fc-4014-9921-a90755c9bdf3',
        imageUrl: 'http://localhost:3101/uploads/gallery/outra.png',
      }),
    );

    expect(response.status).toBe(200);
    expect(await readBoth(id)).toEqual([measure, measure]);
  });
});
