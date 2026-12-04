import { spotDocFixture } from '../services/spot-ops.fixture';
import { SpotDocument } from './spot-document';
import { applyDraftPatch } from './spot-draft';

const CARD = '44444444-4444-4444-8444-444444444444';

/** O spot composto: a oferta falada é o card, o beat leva o id dele, e as regiões ligam o card ao beat pelo id estável. */
const composed = (): SpotDocument => {
  const base = spotDocFixture();
  const typed = {
    id: CARD,
    kind: 'offer',
    source: 'typed',
    productId: null,
    galleryImageId: 'g1',
    snapshot: { name: 'Frango', price: '29,90', originalPrice: null, unit: null, imageUrl: 'u' },
    spoken: 'Frango, por vinte e nove reais e noventa centavos',
  };
  const region = (kind: string, y: number) => ({
    id: `${CARD}:${kind}`,
    kind,
    box: { x: 0.52, y, w: 0.42, h: 0.05 },
    offerBeatId: CARD,
    layer: { source: 'art_pixels' },
  });
  return {
    ...base,
    schemaVersion: 3,
    art: { ...base.art, kind: 'composed' },
    region: { x: 0, y: 0.66, w: 0.4, h: 0.34 },
    coverage: {
      status: 'confirmed',
      source: 'layout',
      regions: [region('photo', 0.1), region('name', 0.2), region('price', 0.3)],
    },
    beats: [base.beats[0], typed],
  } as unknown as SpotDocument;
};

describe('applyDraftPatch no spot composto (SPOT_COMPOSED_ART_LOCKED)', () => {
  it('offers: 422 com "edite a peça" e details.field offers', () => {
    expect(() =>
      applyDraftPatch(composed(), { products: [{ id: 'p', name: 'X', price: 1 }] }, 6),
    ).toThrow(
      expect.objectContaining({
        code: 'SPOT_COMPOSED_ART_LOCKED',
        message: 'As ofertas e a cobertura da peça composta não mudam aqui: edite a peça.',
        details: { field: 'offers' },
      }),
    );
  });

  it('coverage: 422 com details.field coverage', () => {
    expect(() => applyDraftPatch(composed(), { coverage: { regions: [] } as never }, 6)).toThrow(
      expect.objectContaining({
        code: 'SPOT_COMPOSED_ART_LOCKED',
        details: { field: 'coverage' },
      }),
    );
  });

  it('a recusa não muda o documento recebido', () => {
    const doc = composed();
    expect(() => applyDraftPatch(doc, { coverage: { regions: [] } as never }, 6)).toThrow();
    expect(doc).toEqual(composed());
  });

  it('só opening: a abertura muda e as regiões seguem com o mesmo offerBeatId (a P-76 não se repete)', () => {
    const doc = composed();

    const next = applyDraftPatch(doc, { opening: 'Boas ofertas hoje!' }, 6);

    expect(next.beats[0]).toMatchObject({ kind: 'opening', text: 'Boas ofertas hoje!' });
    expect(next.coverage).toEqual(doc.coverage);
    expect(next.coverage.regions.map((region) => region.offerBeatId)).toEqual([CARD, CARD, CARD]);
    expect(next.beats[1].id).toBe(CARD);
  });

  it('a peça montada de hoje segue como está: o mesmo PATCH religa pelo produto e perde o destaque (P-79)', () => {
    const doc = composed();
    const generated = { ...doc, art: { ...doc.art, kind: 'generated', piece: undefined } };

    const next = applyDraftPatch(generated as SpotDocument, { opening: 'Oi!' }, 6);

    expect(next.coverage.regions.map((region) => region.offerBeatId)).toEqual([null, null, null]);
  });
});

describe('applyDraftPatch no spot composto: o gesto (set_preset) segue como hoje', () => {
  it('a janela do personagem sobre um card não impede trocar o gesto: a guarda da silhueta é a da 61', () => {
    const document = composed();
    document.region = { x: 0.5, y: 0.05, w: 0.4, h: 0.4 };

    const next = applyDraftPatch(document, { preset: 'comemora' }, 6);

    expect(next.plan.preset).toBe('comemora');
  });
});
