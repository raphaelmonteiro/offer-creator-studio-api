import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import { envelope, rowOf, useDocumentsE2e } from '../testing/flyer-pro-documents.e2e.testutil';
import { insertDocument } from '../testing/flyer-pro-documents.fixture';
import { imageOf } from '../testing/flyer-pro-thumbnail.fixture';
import type { ListEntry } from '../testing/flyer-pro-documents.e2e.testutil';

const URL_PATTERN = /^\/uploads\/flyer-pro\/thumbnails\/[0-9a-f-]{36}\.jpg\?v=\d+$/;

/**
 * e2e da miniatura da primeira página (`PUT /v1/flyer-pro/documents/:id/thumbnail`), só o fluxo base e o que depende do app
 * montado: o multipart que chega ao serviço, o encarte que não muda (revisão, `updatedAt` e autor, no SQL real), a leitura
 * do N2 e do N3 com a URL, o 422 do arquivo que não é imagem, o 401 sem token e o 404 do id que não é UUID. A borda de
 * formato, tamanho e reencode está no spec do serviço (L-19).
 */
describeIfE2eDb('miniatura do encarte (e2e)', () => {
  const { h, clientA, bruno, open, list } = useDocumentsE2e({ scenes: false });
  const OLD = new Date('2026-11-14T13:00:00.000Z');
  const base = '/v1/flyer-pro/documents';

  const send = (id: string, file: Buffer, contentType: string) =>
    h
      .authed(h.http().put(`${base}/${id}/thumbnail`))
      .attach('file', file, { filename: 'pagina-1', contentType });

  it('guarda o JPEG de 640 px, devolve a URL e o encarte segue na mesma revisão, hora e autor; o N3 e o N2 trazem a URL', async () => {
    const id = await insertDocument(h.dataSource, {
      clientId: clientA(),
      revision: 41,
      updatedAt: OLD,
      updatedByUserId: bruno().id,
    });
    const before = await rowOf(h.dataSource, id);
    expect(before.thumbnailUrl).toBeNull();

    const response = await send(id, await imageOf('png', 1280, 1600), 'image/png');

    expect(response.status).toBe(200);
    const url = envelope<{ thumbnailUrl: string }>(response).data.thumbnailUrl;
    expect(url).toMatch(URL_PATTERN);
    expect(url.startsWith(`/uploads/flyer-pro/thumbnails/${id}.jpg?v=`)).toBe(true);
    const file = path.join(h.uploadsDir, 'flyer-pro', 'thumbnails', `${id}.jpg`);
    expect(await sharp(await fs.readFile(file)).metadata()).toMatchObject({
      format: 'jpeg',
      width: 640,
      height: 800,
    });
    const after = await rowOf(h.dataSource, id);
    expect(after).toEqual({ ...before, thumbnailUrl: url });
    expect(after).toMatchObject({ revision: 41, updatedAt: OLD, updatedByUserId: bruno().id });
    expect((await open(id)).thumbnailUrl).toBe(url);
    const entry = (await list('limit=50')).data.find((e: ListEntry) => e.id === id);
    expect(entry?.thumbnailUrl).toBe(url);
  });

  it('o que não é imagem é 422 FLYER_PRO_THUMBNAIL_INVALID e a coluna fica nula', async () => {
    const id = await insertDocument(h.dataSource, { clientId: clientA() });

    const response = await send(id, Buffer.from('isto não é uma imagem'), 'image/png');

    expect(response.status).toBe(422);
    expect(envelope<unknown>(response).error?.code).toBe('FLYER_PRO_THUMBNAIL_INVALID');
    expect((await rowOf(h.dataSource, id)).thumbnailUrl).toBeNull();
  });

  it('sem token é 401 e o id que não é UUID é 404 FLYER_PRO_NOT_FOUND', async () => {
    const id = await insertDocument(h.dataSource, { clientId: clientA() });
    const body = await imageOf('jpeg', 100, 100);

    const anonymous = await h
      .http()
      .put(`${base}/${id}/thumbnail`)
      .attach('file', body, { filename: 'a.jpg', contentType: 'image/jpeg' });
    const malformed = await send('nao-e-uuid', body, 'image/jpeg');

    expect(anonymous.status).toBe(401);
    expect((await rowOf(h.dataSource, id)).thumbnailUrl).toBeNull();
    expect(malformed.status).toBe(404);
    expect(envelope<unknown>(malformed).error?.code).toBe('FLYER_PRO_NOT_FOUND');
  });
});
