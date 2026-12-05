import { randomUUID } from 'crypto';
import { In } from 'typeorm';
import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import type { SpotComposeDescriptor } from './domain/spot-compose-descriptor';
import { composeDescriptorHash } from './domain/spot-compose-descriptor-hash';
import { GalleryImage } from '../../gallery/entities/gallery-image.entity';
import { composeBlock } from './domain/spot-compose-descriptor.testutil';
import { McSpotVersion } from './entities/mc-spot-version.entity';
import { backPlane } from './services/spot-composed-art.testutil';
import { SpotViewService } from './services/spot-view.service';
import { composeApi, SPOT_COMPOSE_BASE } from './spot-compose-e2e.testutil';
import { spotVideoApi } from './spot-compose-video.e2e.api.testutil';
import { gcWouldDelete } from './spot-compose-video.e2e.gc.testutil';
import { holdUploadRow, waitForBlockedWriters } from './spot-compose-video.e2e.lock.testutil';
import { splitComposedPlanes } from './spot-compose-video.e2e.planes.testutil';
import { finalizeVersionOne, removeSpotRows } from './spot-compose-video.e2e.rows.testutil';
import {
  SPOT_VIDEO_E2E_CONTROLLERS,
  SPOT_VIDEO_E2E_FLAGS,
  SPOT_VIDEO_E2E_PROVIDERS,
} from './spot-compose-video.e2e.world.testutil';

/** O café, o 6º card do descritor de teste: o único "só na tela" (sem fala). */
const COFFEE = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Criação do vídeo, arte recapturada e "o preço mudou" sobre o app montado: guards, multipart, pipe global e SQL real (change 62, task 1.13). */
describeIfE2eDb('Compor a peça: criar o vídeo e o preço mudou (e2e)', () => {
  const h = useE2eHarness({
    controllers: SPOT_VIDEO_E2E_CONTROLLERS,
    providers: SPOT_VIDEO_E2E_PROVIDERS,
  });
  const made = { spots: [] as string[], uploads: [] as string[], drafts: [] as string[] };
  let spot: SpotComposeSeed;
  let token: string;

  beforeAll(async () => {
    const restoreFlags = overrideEnv(SPOT_VIDEO_E2E_FLAGS);
    h.onCleanup(async () => restoreFlags());
    spot = await applySpotComposeSeed(h.dataSource, {
      uploadsDir: h.uploadsDir,
      suffix: `v${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    // roda antes da limpeza da semente: as linhas do spec apontam para o kit dela
    h.onCleanup(() => removeSpotRows(h.dataSource, made));
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
  });

  const { created } = composeApi(
    h,
    () => token,
    () => spot,
  );
  const api = spotVideoApi(h, () => token);
  const countSpots = async () =>
    Number(
      (
        await h.dataSource.query(`SELECT count(*) FROM mc_spots WHERE "userId" = $1`, [
          spot.user.id,
        ])
      )[0].count,
    );

  /** Um rascunho novo, criado e salvo pelas rotas, e o vídeo dele (201) pronto para as operações (`finalized`). */
  async function finalizedSpot() {
    const draft = await created();
    made.drafts.push(draft.id);
    const video = await api.createVideo(draft, await backPlane('9:16'));
    made.spots.push(video.body.data.spotId);
    await finalizeVersionOne(h.dataSource, video.body.data.spotId);
    return { draft, spotId: video.body.data.spotId as string };
  }

  /** A arte recapturada do café com o preço novo (201 com o `uploadId` e o `cardId`). */
  async function recapturedCoffee(spotId: string, base: SpotComposeDescriptor, price: string) {
    const next = structuredClone(base);
    const coffee = composeBlock(next, 'offers').cards[COFFEE];
    coffee.price = price;
    const upload = await api.uploadArt(spotId, next, await backPlane('9:16'));
    made.uploads.push(upload.body.data.uploadId);
    return { upload, cardId: coffee.id, next };
  }

  const quoteOf = async (spotId: string, params: object) =>
    (await api.operation(spotId, 'quote', { operation: 'update_offer', params })).body.data;

  /** A cotação do `update_offer` com a arte recapturada e o `confirm` dela: o corpo do `confirm` (para repetir) e a resposta. */
  async function confirmRecapture(spotId: string, cardId: string, uploadId: string) {
    const quote = await quoteOf(spotId, { offerBeatId: cardId, composedArtUploadId: uploadId });
    const body = { quoteId: quote.quoteId, expectedRevision: quote.expectedRevision };
    return { quote, body, confirmed: await api.operation(spotId, 'confirm', body) };
  }

  it('sem token: 401 nas duas rotas multipart; com o modo desligado: 404 SPOT_COMPOSED_DISABLED; nenhum spot criado', async () => {
    const url = `${SPOT_COMPOSE_BASE}/drafts/${randomUUID()}/video`;
    const anonymous = await h.http().post(url);
    expect(anonymous.status).toBe(401);
    const anonymousArt = await h.http().post(`/v1/commercials/spots/${randomUUID()}/composed-art`);
    expect(anonymousArt.status).toBe(401);

    const restore = overrideEnv({ MC_SPOT_COMPOSED_ENABLED: 'false' });
    try {
      const off = await h.http().post(url).set('Authorization', `Bearer ${token}`);
      expect(off.status).toBe(404);
      expect(off.body.error.code).toBe('SPOT_COMPOSED_DISABLED');
    } finally {
      restore();
    }
    expect(await countSpots()).toBe(0);
  });

  it('cria o vídeo: 201 com o spot composto (versão 1 e rascunho ligados); repetir é 200 com replayed; arte que não é PNG é 400 sem spot', async () => {
    const draft = await created();
    made.drafts.push(draft.id);
    const art = await backPlane('9:16');

    const first = await api.createVideo(draft, art);
    const { spotId } = first.body.data;
    made.spots.push(spotId);
    const again = await api.createVideo(draft, art);

    expect(first.status).toBe(201);
    expect(first.body.data.replayed).toBe(false);
    expect(again.status).toBe(200);
    expect(again.body.data).toEqual({ spotId, replayed: true });
    expect(await countSpots()).toBe(1);
    const [version] = await h.dataSource.query(
      `SELECT status, document->'art'->>'kind' AS kind, document->'art'->'composed'->>'draftId' AS "draftId"
         FROM mc_spot_versions WHERE "spotId" = $1`,
      [spotId],
    );
    expect(version).toEqual({ status: 'draft', kind: 'composed', draftId: draft.id });
    const [row] = await h.dataSource.query(
      `SELECT "spotId" FROM mc_spot_compose_drafts WHERE id = $1`,
      [draft.id],
    );
    expect(row.spotId).toBe(spotId);

    const ids = composeBlock(draft.document, 'offers').cards.map((card) => card.galleryImageId);
    const photos = await h.dataSource.getRepository(GalleryImage).findBy({ id: In(ids) });
    const versionRow = await h.dataSource.getRepository(McSpotVersion).findOneByOrFail({ spotId });
    const { document } = await h.app.app.get(SpotViewService).versionView(versionRow);
    const { composed } = document.art;
    expect(photos).toHaveLength(new Set(ids).size);
    expect(composed.galleryImageUrls).toEqual(Object.fromEntries(photos.map((p) => [p.id, p.url])));
    expect(JSON.stringify(composed.descriptor)).not.toContain('/gallery/');

    const other = await created();
    made.drafts.push(other.id);
    const notPng = await api.createVideo(other, Buffer.from('isto não é uma imagem'));
    expect(notPng.status).toBe(400);
    expect(notPng.body.error.code).toBe('SPOT_COMPOSE_ART_INVALID');
    expect(await countSpots()).toBe(1);
  });

  it('card só na tela: a arte nova sobe, a cotação dá 0 crédito, o confirm cria a versão 2 sem tocar a 1 e repetir o confirm é replay', async () => {
    const { draft, spotId } = await finalizedSpot();
    const { upload, cardId, next } = await recapturedCoffee(spotId, draft.document, '13,90');
    const { uploadId } = upload.body.data;

    const { quote, body, confirmed } = await confirmRecapture(spotId, cardId, uploadId);
    const replay = await api.operation(spotId, 'confirm', body);

    expect(upload.status).toBe(201);
    expect(upload.body.data).toMatchObject({ cardId, spoken: false });
    expect(quote).toMatchObject({ credits: 0, breakdown: [] });
    expect(confirmed.status).toBe(202);
    expect(replay.body.data.replayed).toBe(true);
    const versions = await h.dataSource.query(
      `SELECT version, origin, status, "ownCredits", document->'art'->>'assetId' AS asset,
              document->'art'->'composed'->>'descriptorHash' AS hash
         FROM mc_spot_versions WHERE "spotId" = $1 ORDER BY version`,
      [spotId],
    );
    expect(versions.map((v: { version: number }) => v.version)).toEqual([1, 2]);
    expect(versions[0]).toMatchObject({ status: 'finalized' });
    expect(versions[1]).toMatchObject({
      origin: 'update_offer',
      ownCredits: 0,
      asset: uploadId,
      hash: composeDescriptorHash(next),
    });
    expect(versions[1].status).toMatch(/^(approved|assembling)$/);
  });

  it('uso único: duas confirmações do mesmo upload ao mesmo tempo, uma cria a versão 2 e a outra recebe 422 SPOT_COMPOSED_ART_USED', async () => {
    const { draft, spotId } = await finalizedSpot();
    const { upload, cardId } = await recapturedCoffee(spotId, draft.document, '12,90');
    const { uploadId } = upload.body.data;
    const params = { offerBeatId: cardId, composedArtUploadId: uploadId };
    const [a, b] = [await quoteOf(spotId, params), await quoteOf(spotId, params)];
    const confirm = (quote: { quoteId: string; expectedRevision: number }) =>
      api.operation(spotId, 'confirm', {
        quoteId: quote.quoteId,
        expectedRevision: quote.expectedRevision,
      });

    const release = await holdUploadRow(h.dataSource, uploadId);
    const both = Promise.all([confirm(a), confirm(b)]);
    await waitForBlockedWriters(h.dataSource, 2);
    await release();
    const responses = await both;

    expect(responses.map((r) => r.status).sort()).toEqual([202, 422]);
    const lost = responses.find((r) => r.status === 422);
    expect(lost.body.error.code).toBe('SPOT_COMPOSED_ART_USED');
    const [count] = await h.dataSource.query(
      `SELECT count(*)::int AS versions FROM mc_spot_versions WHERE "spotId" = $1`,
      [spotId],
    );
    expect(count.versions).toBe(2);
    const [meta] = await h.dataSource.query(
      `SELECT metadata->'composedUpload'->>'usedAt' AS "usedAt" FROM animation_assets WHERE id = $1`,
      [uploadId],
    );
    expect(meta.usedAt).not.toBeNull();
  });

  it('GC aos 31 dias: as artes das versões 1 e 2 do spot composto ficam (a corrente é a 2) e a arte recapturada sem uso sai (video_art_unreferenced)', async () => {
    const { draft, spotId } = await finalizedSpot();
    const [{ backId }] = await h.dataSource.query(
      `SELECT document->'art'->>'assetId' AS "backId" FROM mc_spot_versions WHERE "spotId" = $1`,
      [spotId],
    );
    const { frontId, flatId } = await splitComposedPlanes(h.dataSource, spotId, backId);
    made.uploads.push(frontId, flatId);
    const second = await recapturedCoffee(spotId, draft.document, '13,90');
    const secondId = second.upload.body.data.uploadId;
    expect((await confirmRecapture(spotId, second.cardId, secondId)).confirmed.status).toBe(202);
    const [current] = await h.dataSource.query(
      `SELECT v.version FROM mc_spots s JOIN mc_spot_versions v ON v.id = s."currentVersionId" WHERE s.id = $1`,
      [spotId],
    );
    const unused = await recapturedCoffee(spotId, second.next, '11,90');
    const unusedId = unused.upload.body.data.uploadId;

    const selected = await gcWouldDelete(h.dataSource, new Date(Date.now() + 31 * DAY_MS));

    expect(current.version).toBe(2);
    const mine = new Set([backId, frontId, flatId, secondId, unusedId]);
    expect(selected.filter((item) => mine.has(item.assetId))).toEqual([
      { assetId: unusedId, reason: 'video_art_unreferenced' },
    ]);
  });
});
