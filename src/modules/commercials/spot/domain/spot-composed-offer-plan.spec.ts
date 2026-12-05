import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composedSpotDocument } from './spot-composed-document.testutil';
import { planComposedOffer } from './spot-composed-offer-plan';
import {
  composedUploadMeta,
  UPLOADED_BACK_ASSET,
  UPLOADED_FLAT_HASH,
} from './spot-composed-upload-meta.testutil';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';

const cardsOf = (descriptor: SpotComposeDescriptor) => composeBlock(descriptor, 'offers').cards;
const changed = (change: (descriptor: SpotComposeDescriptor) => void) => {
  const next = composeDescriptorFixture();
  change(next);
  return next;
};
const MACARONI = cardsOf(composeDescriptorFixture())[1].id;
const COFFEE = cardsOf(composeDescriptorFixture())[5].id;

const refusedWith = (call: () => unknown) => {
  try {
    call();
  } catch (err) {
    return err as { code?: string; getResponse?: () => unknown };
  }
  throw new Error('devia ser recusado');
};

describe('planComposedOffer: o update_offer do spot composto com a arte recapturada (D-19)', () => {
  it('card falado com preço novo: o documento novo leva a arte, o descritor e o hash novos e a fala nova do card', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));
    const document = composedSpotDocument();

    const plan = planComposedOffer(document, composedUploadMeta(next), MACARONI);

    expect(plan).toMatchObject({ speechChanged: true, change: { cardId: MACARONI, spoken: true } });
    expect(plan.document.art).toMatchObject({
      kind: 'composed',
      assetId: UPLOADED_BACK_ASSET,
      hash: UPLOADED_FLAT_HASH,
      composed: {
        descriptor: next,
        descriptorHash: composeDescriptorHash(next),
        foregroundAssetId: null,
        flatAssetId: UPLOADED_BACK_ASSET,
      },
    });
    const beat = plan.document.beats.find((b) => b.id === MACARONI);
    expect(beat).toMatchObject({
      kind: 'offer',
      snapshot: { name: 'Macarrão Espaguete 500g', price: '3,99' },
      spoken: 'Macarrão Espaguete 500g, por três reais e noventa e nove centavos',
    });
  });

  it('só o beat do card mudou: os outros beats, a cobertura, a região e o resto do documento ficam', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));
    const document = composedSpotDocument();

    const { document: after } = planComposedOffer(document, composedUploadMeta(next), MACARONI);

    expect(after.beats.filter((b) => b.id !== MACARONI)).toEqual(
      document.beats.filter((b) => b.id !== MACARONI),
    );
    expect(after.beats).toHaveLength(document.beats.length);
    expect({ ...after, beats: [], art: null }).toEqual({ ...document, beats: [], art: null });
  });

  it('a foto do card, a estimativa e o rascunho de origem ficam como estavam', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));
    const document = composedSpotDocument();

    const { document: after } = planComposedOffer(document, composedUploadMeta(next), MACARONI);

    const before = document.beats.find((b) => b.id === MACARONI);
    expect(after.beats.find((b) => b.id === MACARONI)).toMatchObject({
      galleryImageId: before.kind === 'offer' && before.source === 'typed' && before.galleryImageId,
      snapshot: { imageUrl: before.kind === 'offer' && before.snapshot.imageUrl },
    });
    expect(after.art.composed.estimate).toEqual(document.art.composed.estimate);
    expect(after.art.composed.draftId).toBe(document.art.composed.draftId);
  });

  it('nome novo no card falado: a fala muda', () => {
    const next = changed((d) => (cardsOf(d)[1].name = 'Macarrão Parafuso 500g'));

    const plan = planComposedOffer(composedSpotDocument(), composedUploadMeta(next), MACARONI);

    expect(plan.speechChanged).toBe(true);
    expect(plan.beats.next.snapshot.name).toBe('Macarrão Parafuso 500g');
  });

  it.each([
    ['a unidade', (d: SpotComposeDescriptor) => (cardsOf(d)[2].unit = 'kg')],
    ['o preço "de"', (d: SpotComposeDescriptor) => (cardsOf(d)[2].originalPrice = '34,90')],
  ])(
    'card falado com só %s novo: a fala não muda (o clipe fica), mas o beat leva o dado novo',
    (_n, change) => {
      const next = changed(change);
      const frango = cardsOf(next)[2].id;

      const plan = planComposedOffer(composedSpotDocument(), composedUploadMeta(next), frango);

      expect(plan.speechChanged).toBe(false);
      expect(plan.beats.next.snapshot).toMatchObject({
        unit: cardsOf(next)[2].unit,
        originalPrice: cardsOf(next)[2].originalPrice,
      });
    },
  );

  it('card só na tela: nenhum beat muda, speechChanged é falso e a arte é a nova', () => {
    const next = changed((d) => (cardsOf(d)[5].price = '13,90'));
    const document = composedSpotDocument();

    const plan = planComposedOffer(document, composedUploadMeta(next), COFFEE);

    expect(plan).toMatchObject({ speechChanged: false, beats: null, change: { spoken: false } });
    expect(plan.document.beats).toEqual(document.beats);
    expect(plan.document.art.assetId).toBe(UPLOADED_BACK_ASSET);
    expect(plan.document.art.composed.descriptor).toEqual(next);
  });

  it('com plano da frente: os dois ids novos entram no documento', () => {
    const next = changed((d) => (cardsOf(d)[5].price = '13,90'));
    const meta = composedUploadMeta(next, {
      foregroundAssetId: '00000000-0000-4000-8000-0000000000b2',
      flatAssetId: '00000000-0000-4000-8000-0000000000b3',
    });

    const { document } = planComposedOffer(composedSpotDocument(), meta, COFFEE);

    expect(document.art.composed).toMatchObject({
      foregroundAssetId: '00000000-0000-4000-8000-0000000000b2',
      flatAssetId: '00000000-0000-4000-8000-0000000000b3',
    });
  });

  it('o offerBeatId do pedido não é o card do upload: 400 VALIDATION_ERROR', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));

    const error = refusedWith(() =>
      planComposedOffer(composedSpotDocument(), composedUploadMeta(next), COFFEE),
    );

    expect(error.getResponse?.()).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'offerBeatId: não é o card da arte enviada.',
    });
  });

  it('o descritor da versão corrente já mudou de outro card depois do upload (base velha): SPOT_COMPOSED_CHANGE_INVALID', () => {
    const current = changed((d) => (cardsOf(d)[0].price = '17,90'));
    const upload = changed((d) => (cardsOf(d)[1].price = '3,99'));

    const error = refusedWith(() =>
      planComposedOffer(composedSpotDocument(current), composedUploadMeta(upload), MACARONI),
    );

    expect(error.code).toBe('SPOT_COMPOSED_CHANGE_INVALID');
  });

  it('o upload é igual ao descritor da versão corrente (já aplicado): SPOT_OFFER_UNCHANGED', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));

    const error = refusedWith(() =>
      planComposedOffer(composedSpotDocument(next), composedUploadMeta(next), MACARONI),
    );

    expect(error.code).toBe('SPOT_OFFER_UNCHANGED');
  });

  it('spot que não é composto: SPOT_COMPOSED_CHANGE_INVALID', () => {
    const document = composedSpotDocument();
    document.art.kind = 'upload';

    const error = refusedWith(() =>
      planComposedOffer(document, composedUploadMeta(composeDescriptorFixture()), MACARONI),
    );

    expect(error.code).toBe('SPOT_COMPOSED_CHANGE_INVALID');
  });

  it('o documento de entrada e o descritor do upload não são alterados nem divididos', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));
    const document = composedSpotDocument();
    const before = JSON.stringify(document);

    const { document: after } = planComposedOffer(document, composedUploadMeta(next), MACARONI);

    expect(JSON.stringify(document)).toBe(before);
    expect(after.art.composed.descriptor).not.toBe(next);
  });
});
