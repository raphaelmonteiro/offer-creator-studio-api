import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { compiledFixture } from './spot-ops.fixture';
import { coffeeAt, OFFER_CARDS, OFFER_UPLOAD_ID, uploadRow } from './spot-composed-offer.testutil';
import { changedDescriptor, macaroniAt } from './spot-composed-art-upload.testutil';
import { setup } from './spot-quote.fixture';

const finalized = (document = composedSpotDocument()) => ({
  document,
  compiled: compiledFixture(24_000),
  status: 'finalized',
  rounds: 1,
});
const body = (offerBeatId: string, ...upload: [unknown?]) => ({
  operation: 'update_offer' as const,
  params: { offerBeatId, composedArtUploadId: upload.length ? upload[0] : OFFER_UPLOAD_ID },
});
const refused = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code }),
  );

describe('SpotQuoteService: update_offer do spot composto com a arte recapturada (D-19)', () => {
  it('card falado: cota a fala nova do beat com a conferência e o clipe novo, e traz os valores em US$ da cotação', async () => {
    const { service, saved, products } = setup(finalized(), {
      assets: [uploadRow(macaroniAt('3,99'))],
    });

    const view = await service.quote('u1', 's1', body(OFFER_CARDS.macaroni));

    expect(view.credits).toBeGreaterThan(0);
    expect(view.breakdown.map((line) => line.label)).toEqual(['clip', 'speech', 'check']);
    expect(view.blocked).toBeNull();
    expect(view.estimateUsd).toBeGreaterThan(0);
    expect(view.composedEstimateUsd).toBe(2.44);
    expect(saved[0].params).toMatchObject({
      offerBeatId: OFFER_CARDS.macaroni,
      composedArtUploadId: OFFER_UPLOAD_ID,
    });
    expect(products.findOne).not.toHaveBeenCalled();
  });

  it('card só na tela: 0 crédito, nenhuma linha no detalhamento e nada de fala nem de clipe', async () => {
    const { service, saved } = setup(finalized(), { assets: [uploadRow(coffeeAt('13,90'))] });

    const view = await service.quote('u1', 's1', body(OFFER_CARDS.coffee));

    expect(view).toMatchObject({ credits: 0, breakdown: [], blocked: null });
    expect(saved[0]).toMatchObject({ credits: 0, estimatedUsd: 0 });
  });

  it.each([
    ['a unidade', changedDescriptor((d) => (composeBlock(d, 'offers').cards[2].unit = 'kg'))],
    [
      'o preço "de"',
      changedDescriptor((d) => (composeBlock(d, 'offers').cards[2].originalPrice = '34,90')),
    ],
  ])(
    'card falado em que só %s mudou: a fala é a mesma, só remonta, 0 crédito',
    async (_n, next) => {
      const { service } = setup(finalized(), { assets: [uploadRow(next)] });

      const view = await service.quote('u1', 's1', body(OFFER_CARDS.chicken));

      expect(view).toMatchObject({ credits: 0, breakdown: [] });
    },
  );

  it('a cotação não gasta o upload: o uso único só é gravado no confirm', async () => {
    const row = uploadRow(macaroniAt('3,99'));
    const before = JSON.stringify(row);
    const { service } = setup(finalized(), { assets: [row] });

    await service.quote('u1', 's1', body(OFFER_CARDS.macaroni));
    await service.quote('u1', 's1', body(OFFER_CARDS.macaroni));

    expect(JSON.stringify(row)).toBe(before);
  });
});

describe('SpotQuoteService: as recusas do update_offer composto, na ordem', () => {
  const macaroni = () => uploadRow(macaroniAt('3,99'));

  it.each([
    ['ausente', undefined],
    ['null', null],
  ])(
    '1. sem composedArtUploadId (%s): 422 SPOT_COMPOSED_ART_REQUIRED antes de ler o upload',
    async (_n, value) => {
      const { service, saved } = setup(finalized(), { assets: [macaroni()] });

      expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni, value)))).toEqual({
        status: 422,
        code: 'SPOT_COMPOSED_ART_REQUIRED',
      });
      expect(saved).toHaveLength(0);
    },
  );

  it('2. composedArtUploadId que não é uuid: 400 VALIDATION_ERROR', async () => {
    const { service } = setup(finalized(), { assets: [macaroni()] });

    expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni, 'x')))).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it.each([
    ['upload que não existe', []],
    ['upload de outro usuário', [uploadRow(macaroniAt('3,99'), { userId: 'u2' })]],
    ['upload de outro spot', [uploadRow(macaroniAt('3,99'), { meta: { spotId: 's9' } })]],
  ])('3. %s: 404 SPOT_COMPOSED_ART_NOT_FOUND, sem dizer qual dos três', async (_n, assets) => {
    const { service, saved } = setup(finalized(), { assets });

    expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni)))).toEqual({
      status: 404,
      code: 'SPOT_COMPOSED_ART_NOT_FOUND',
    });
    expect(saved).toHaveLength(0);
  });

  it('3b. a recusa do upload de outro spot diz "Esta arte não foi encontrada. Mude o preço de novo." e nada é gravado', async () => {
    const other = uploadRow(macaroniAt('3,99'), { meta: { spotId: 's9' } });
    const { service, saved } = setup(finalized(), { assets: [other] });

    const refusal = await service.quote('u1', 's1', body(OFFER_CARDS.macaroni)).then(
      () => null,
      (e) => e.response,
    );

    expect(refusal).toMatchObject({
      code: 'SPOT_COMPOSED_ART_NOT_FOUND',
      message: 'Esta arte não foi encontrada. Mude o preço de novo.',
    });
    expect(saved).toHaveLength(0);
  });

  it('4. upload já usado: 422 SPOT_COMPOSED_ART_USED, antes de conferir o descritor', async () => {
    const used = uploadRow(
      changedDescriptor((d) => {
        const { cards } = composeBlock(d, 'offers');
        cards[0].price = '1,00';
        cards[1].price = '2,00';
      }),
      { meta: { usedAt: '2026-12-04T10:00:00.000Z' } },
    );
    const { service } = setup(finalized(), { assets: [used] });

    expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni)))).toEqual({
      status: 422,
      code: 'SPOT_COMPOSED_ART_USED',
    });
  });

  it('5. upload que muda dois cards (ou outro bloco): 422 SPOT_COMPOSED_CHANGE_INVALID', async () => {
    const two = changedDescriptor((d) => {
      const { cards } = composeBlock(d, 'offers');
      cards[0].price = '1,00';
      cards[1].price = '2,00';
    });
    const { service } = setup(finalized(), { assets: [uploadRow(two)] });

    expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni)))).toEqual({
      status: 422,
      code: 'SPOT_COMPOSED_CHANGE_INVALID',
    });
  });

  it('5b. a versão corrente já tem o preço do upload (nada a mudar): 422 SPOT_OFFER_UNCHANGED', async () => {
    const document = composedSpotDocument(macaroniAt('3,99'));
    const { service } = setup(finalized(document), { assets: [macaroni()] });

    expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni)))).toEqual({
      status: 422,
      code: 'SPOT_OFFER_UNCHANGED',
    });
  });

  it('6. offerBeatId que não é o card do upload: 400 VALIDATION_ERROR com a mensagem da spec', async () => {
    const { service, saved } = setup(finalized(), { assets: [macaroni()] });

    const refusal = await service.quote('u1', 's1', body(OFFER_CARDS.coffee)).then(
      () => null,
      (e) => ({ status: e.status, ...e.response }),
    );

    expect(refusal).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'offerBeatId: não é o card da arte enviada.',
    });
    expect(saved).toHaveLength(0);
  });

  it('o estado da versão vem antes de tudo: fora de finalized é 409 sem ler o upload', async () => {
    const { service } = setup({ ...finalized(), status: 'in_review' }, { assets: [macaroni()] });

    expect(await refused(service.quote('u1', 's1', body(OFFER_CARDS.macaroni)))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
  });
});
