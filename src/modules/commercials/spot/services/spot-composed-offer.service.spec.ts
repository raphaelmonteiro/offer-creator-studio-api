import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import type { SpotDocument } from '../domain/spot-document';
import {
  assetRepository,
  coffeeAt,
  OFFER_CARDS,
  OFFER_UPLOAD_ID,
  uploadRow,
} from './spot-composed-offer.testutil';
import { changedDescriptor, macaroniAt } from './spot-composed-art-upload.testutil';
import { SpotComposedOfferService } from './spot-composed-offer.service';

const CLAIM = jest.fn();
jest.mock('./spot-composed-upload-lookup', () => ({
  ...jest.requireActual('./spot-composed-upload-lookup'),
  claimComposedUpload: (...args: unknown[]) => CLAIM(...args),
}));

function setup(rows: Array<Record<string, unknown>>, claimWins = true) {
  CLAIM.mockReset().mockResolvedValue(claimWins);
  const dataSource = { getRepository: () => assetRepository(rows) };
  const manager = { tx: true };
  const speech = {
    confirmDocument: jest.fn(
      async (_ctx: unknown, _doc: unknown, after?: (m: unknown) => Promise<void>) => {
        await after?.(manager);
        return true;
      },
    ),
  };
  const operations = {
    reassemble: jest.fn(
      async (_ctx: unknown, _doc: unknown, after?: (m: unknown) => Promise<void>) => {
        await after?.(manager);
        return true;
      },
    ),
  };
  const service = new SpotComposedOfferService(
    dataSource as never,
    speech as never,
    operations as never,
  );
  const ctx = (offerBeatId: string, composedArtUploadId: unknown = OFFER_UPLOAD_ID) =>
    ({
      spot: { id: 's1', userId: 'u1', revision: 4 },
      version: { id: 'v1', status: 'finalized' },
      document: composedSpotDocument(),
      quote: {
        id: 'q1',
        operation: 'update_offer',
        credits: 3,
        params: { offerBeatId, composedArtUploadId },
      },
      dto: { quoteId: 'q1', expectedRevision: 4 },
    }) as never;
  return { service, speech, operations, manager, ctx };
}
const refusal = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code ?? e.code }),
  );

describe('SpotComposedOfferService.confirm: o preço mudou no spot composto (D-19)', () => {
  it('card falado com a fala mudada: a versão N+1 segue o caminho da fala de hoje, com a arte, o descritor e o beat novos', async () => {
    const next = macaroniAt('3,99');
    const { service, speech, operations, ctx } = setup([uploadRow(next)]);

    await expect(service.confirm(ctx(OFFER_CARDS.macaroni))).resolves.toBe(true);

    expect(operations.reassemble).not.toHaveBeenCalled();
    const [, document] = speech.confirmDocument.mock.calls[0] as [unknown, SpotDocument];
    expect(document.art.composed.descriptor).toEqual(next);
    expect(document.beats.find((b: { id: string }) => b.id === OFFER_CARDS.macaroni)).toMatchObject(
      {
        snapshot: { price: '3,99' },
      },
    );
  });

  it('card só na tela: só remonta, com a arte e o descritor novos e os beats de antes', async () => {
    const next = coffeeAt('13,90');
    const { service, speech, operations, ctx } = setup([uploadRow(next)]);

    const current = ctx(OFFER_CARDS.coffee) as { document: { beats: unknown } };

    await expect(service.confirm(current as never)).resolves.toBe(true);

    expect(speech.confirmDocument).not.toHaveBeenCalled();
    const [, document] = operations.reassemble.mock.calls[0] as [unknown, SpotDocument];
    expect(document.art.composed.descriptor).toEqual(next);
    expect(document.beats).toEqual(current.document.beats);
  });

  it('card falado em que só a unidade mudou: só remonta (a fala é a mesma)', async () => {
    const next = changedDescriptor((d) => (composeBlock(d, 'offers').cards[2].unit = 'kg'));
    const { service, speech, operations, ctx } = setup([uploadRow(next)]);

    await service.confirm(ctx(OFFER_CARDS.chicken));

    expect(speech.confirmDocument).not.toHaveBeenCalled();
    expect(operations.reassemble).toHaveBeenCalledTimes(1);
  });

  it('grava o uso único do upload do dono, na transação da versão nova (o gancho roda com o manager dela)', async () => {
    const { service, manager, ctx } = setup([uploadRow(macaroniAt('3,99'))]);

    await service.confirm(ctx(OFFER_CARDS.macaroni));

    expect(CLAIM).toHaveBeenCalledWith(manager, 'u1', OFFER_UPLOAD_ID);
  });

  it.each([
    ['card falado', macaroniAt('3,99'), OFFER_CARDS.macaroni],
    ['card só na tela', coffeeAt('13,90'), OFFER_CARDS.coffee],
  ])(
    'perdeu a corrida do upload (%s): 422 SPOT_COMPOSED_ART_USED e a transação desfaz tudo',
    async (_n, next, card) => {
      const { service, ctx } = setup([uploadRow(next)], false);

      expect(await refusal(service.confirm(ctx(card)))).toEqual({
        status: undefined,
        code: 'SPOT_COMPOSED_ART_USED',
      });
    },
  );

  it('upload já usado antes de confirmar (segunda cotação do mesmo upload): USED, sem versão nem gancho', async () => {
    const used = uploadRow(macaroniAt('3,99'), { meta: { usedAt: '2026-12-04T10:00:00.000Z' } });
    const { service, speech, operations, ctx } = setup([used]);

    expect(await refusal(service.confirm(ctx(OFFER_CARDS.macaroni)))).toMatchObject({
      code: 'SPOT_COMPOSED_ART_USED',
    });
    expect(speech.confirmDocument).not.toHaveBeenCalled();
    expect(operations.reassemble).not.toHaveBeenCalled();
    expect(CLAIM).not.toHaveBeenCalled();
  });

  it('upload de outro spot ou que sumiu: 404 sem versão', async () => {
    const other = uploadRow(macaroniAt('3,99'), { meta: { spotId: 's9' } });
    const { service, speech, operations, ctx } = setup([other]);

    expect(await refusal(service.confirm(ctx(OFFER_CARDS.macaroni)))).toEqual({
      status: 404,
      code: 'SPOT_COMPOSED_ART_NOT_FOUND',
    });
    expect(speech.confirmDocument).not.toHaveBeenCalled();
    expect(operations.reassemble).not.toHaveBeenCalled();
  });

  it('versão corrente que mudou de outro card depois do upload: CHANGE_INVALID e nada é criado', async () => {
    const { service, speech, operations, ctx } = setup([uploadRow(macaroniAt('3,99'))]);
    const current = ctx(OFFER_CARDS.macaroni) as { document: unknown };
    current.document = composedSpotDocument(
      changedDescriptor((d) => (composeBlock(d, 'offers').cards[0].price = '17,90')),
    );

    expect(await refusal(service.confirm(current as never))).toMatchObject({
      code: 'SPOT_COMPOSED_CHANGE_INVALID',
    });
    expect(speech.confirmDocument).not.toHaveBeenCalled();
    expect(operations.reassemble).not.toHaveBeenCalled();
  });

  it('cotação sem composedArtUploadId (que a cotação já recusa): SPOT_COMPOSED_ART_REQUIRED, sem ler o upload', async () => {
    const { service, speech, ctx } = setup([uploadRow(macaroniAt('3,99'))]);

    expect(await refusal(service.confirm(ctx(OFFER_CARDS.macaroni, null)))).toMatchObject({
      code: 'SPOT_COMPOSED_ART_REQUIRED',
    });
    expect(speech.confirmDocument).not.toHaveBeenCalled();
  });
});
