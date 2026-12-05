import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import {
  assetRepository,
  OFFER_SPOT_ID,
  OFFER_UPLOAD_ID,
  OFFER_USER_ID,
  uploadRow,
} from './spot-composed-offer.testutil';
import { macaroniAt } from './spot-composed-art-upload.testutil';
import { findComposedUpload } from './spot-composed-upload-lookup';

const dataSourceOf = (rows: Array<Record<string, unknown>>) => ({
  getRepository: () => assetRepository(rows),
});
const find = (rows: Array<Record<string, unknown>>, user = OFFER_USER_ID, spot = OFFER_SPOT_ID) =>
  findComposedUpload(dataSourceOf(rows) as never, user, spot, OFFER_UPLOAD_ID);
const refusal = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code ?? e.code }),
  );

describe('findComposedUpload: o que a rota da arte recapturada guardou', () => {
  it('devolve o metadado do dono e do spot, com o descritor novo e o uso em aberto', async () => {
    const next = macaroniAt('3,99');

    const meta = await find([uploadRow(next)]);

    expect(meta).toMatchObject({ spotId: OFFER_SPOT_ID, descriptor: next, usedAt: null });
  });

  it.each([
    ['upload que não existe', [], OFFER_USER_ID, OFFER_SPOT_ID],
    ['upload de outro usuário', [uploadRow(macaroniAt('3,99'))], 'u2', OFFER_SPOT_ID],
    ['upload de outro spot', [uploadRow(macaroniAt('3,99'))], OFFER_USER_ID, 's9'],
    [
      'linha sem o metadado do spot composto',
      [{ id: OFFER_UPLOAD_ID, userId: OFFER_USER_ID, kind: 'video_art', metadata: {} }],
      OFFER_USER_ID,
      OFFER_SPOT_ID,
    ],
  ])('%s: 404 SPOT_COMPOSED_ART_NOT_FOUND', async (_n, rows, user, spot) => {
    expect(await refusal(find(rows, user, spot))).toEqual({
      status: 404,
      code: 'SPOT_COMPOSED_ART_NOT_FOUND',
    });
  });

  it('upload com usedAt: 422 SPOT_COMPOSED_ART_USED com a mensagem da spec', async () => {
    const used = uploadRow(macaroniAt('3,99'), { meta: { usedAt: '2026-12-04T10:00:00.000Z' } });

    const error = await find([used]).catch((e) => e);

    expect(error).toMatchObject({
      code: 'SPOT_COMPOSED_ART_USED',
      message: 'Esta arte já foi usada. Mude o preço de novo.',
    });
  });

  it('só procura a linha `video_art` do id e do dono (a chave do metadado de outra linha não vale)', async () => {
    const other = { ...uploadRow(composeDescriptorFixture()), kind: 'scene_clip' };

    expect(await refusal(find([other]))).toMatchObject({ code: 'SPOT_COMPOSED_ART_NOT_FOUND' });
  });
});
