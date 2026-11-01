import { spotDocFixture, OFFER_ID } from '../services/spot-ops.fixture';
import { SpotBeat, SpotDocument } from './spot-document';
import { editScriptInDocument, scaleWindow, updateOfferInDocument } from './spot-operations';

const doc = (regions: unknown[] = []): SpotDocument =>
  spotDocFixture({
    coverage: { status: 'confirmed', source: 'layout', regions },
  }) as unknown as SpotDocument;

const card = {
  id: 'card',
  kind: 'photo',
  box: { x: 0.5, y: 0.1, w: 0.4, h: 0.5 },
  offerBeatId: OFFER_ID,
  layer: { source: 'art_pixels' },
};

const next = (price: string): SpotBeat => ({
  id: OFFER_ID,
  kind: 'offer',
  source: 'catalog',
  productId: 'p1',
  snapshot: { name: 'Arroz', price, originalPrice: null, unit: null, imageUrl: null },
  spoken: 'x',
});

let seq = 0;
const newId = () => `new-${(seq += 1)}`;

describe('updateOfferInDocument (D37)', () => {
  it('mesmo produto: só uma faixa de 30 % de baixo do cartão vira texto; o cartão segue como a arte', () => {
    seq = 0;
    const out = updateOfferInDocument(
      doc([card]),
      { offerBeatId: OFFER_ID, next: next('19,90'), productChanged: false },
      newId,
    );
    expect(out.coverage.regions).toHaveLength(2);
    const price = out.coverage.regions[1];
    expect(price).toMatchObject({
      kind: 'price',
      offerBeatId: OFFER_ID,
      layer: { source: 'text' },
    });
    expect(price.box.y).toBeCloseTo(0.1 + 0.5 * 0.7);
    expect(price.box.h).toBeCloseTo(0.5 * 0.3);
    expect(out.coverage.regions[0].layer).toEqual({ source: 'art_pixels' });
    expect(out.beats.find((b) => b.id === OFFER_ID)).toMatchObject({
      snapshot: { price: '19,90' },
    });
  });

  it('produto novo: foto do cartão inteiro como imagem + faixas de nome (acima) e de preço', () => {
    seq = 0;
    const out = updateOfferInDocument(
      doc([card]),
      { offerBeatId: OFFER_ID, next: next('9,90'), productChanged: true },
      newId,
    );
    expect(out.coverage.regions[0].layer).toEqual({ source: 'image' });
    const kinds = out.coverage.regions.slice(1).map((r) => r.kind);
    expect(kinds).toEqual(['price', 'name']);
    const [price, name] = out.coverage.regions.slice(1);
    expect(name.box.y + name.box.h).toBeCloseTo(price.box.y);
  });

  it('o operador marcou price/name à parte: valem as caixas dele, sem faixas novas', () => {
    const price = {
      id: 'p',
      kind: 'price',
      box: { x: 0.6, y: 0.5, w: 0.2, h: 0.05 },
      offerBeatId: OFFER_ID,
      layer: { source: 'art_pixels' },
    };
    const out = updateOfferInDocument(
      doc([price]),
      { offerBeatId: OFFER_ID, next: next('1,00'), productChanged: false },
      newId,
    );
    expect(out.coverage.regions).toHaveLength(1);
    expect(out.coverage.regions[0].layer).toMatchObject({
      source: 'text',
      textStyle: { fontFamily: 'DejaVu Sans' },
    });
  });

  it('oferta sem região ligada: 422 SPOT_OFFER_REGION_MISSING (não há onde redesenhar)', () => {
    expect(() =>
      updateOfferInDocument(doc([]), {
        offerBeatId: OFFER_ID,
        next: next('1,00'),
        productChanged: false,
      }),
    ).toThrow(expect.objectContaining({ code: 'SPOT_OFFER_REGION_MISSING' }));
  });

  it('não muda o documento de origem (imutável)', () => {
    const base = doc([card]);
    updateOfferInDocument(
      base,
      { offerBeatId: OFFER_ID, next: next('2,00'), productChanged: true },
      newId,
    );
    expect(base.coverage.regions).toHaveLength(1);
    expect(base.coverage.regions[0].layer).toEqual({ source: 'art_pixels' });
  });
});

describe('editScriptInDocument', () => {
  it('troca o texto mantendo o id do beat e cria o fechamento que não existia', () => {
    const out = editScriptInDocument(doc(), { opening: 'Oi, pessoal!', closing: 'Até amanhã!' });
    expect(out.beats[0]).toMatchObject({ id: 'op', kind: 'opening', text: 'Oi, pessoal!' });
    expect(out.beats[out.beats.length - 1]).toMatchObject({ kind: 'closing', text: 'Até amanhã!' });
    expect(out.beats).toHaveLength(3);
  });

  it('texto com preço é recusado e o documento anterior fica como estava', () => {
    const base = doc();
    expect(() => editScriptInDocument(base, { opening: 'Tudo por R$ 9,99 hoje' })).toThrow(
      expect.objectContaining({ code: 'SPOT_TEXT_HAS_PRICE' }),
    );
    expect(base.beats[0]).toMatchObject({ text: 'Olha as ofertas!' });
  });
});

describe('scaleWindow', () => {
  it('mantém a escala e proporciona o deslocamento ao tamanho novo', () => {
    expect(
      scaleWindow(
        { scale: 0.98, dx: 10, dy: -4, score: 0.8 },
        { w: 400, h: 400 },
        { w: 600, h: 300 },
      ),
    ).toEqual({
      scale: 0.98,
      dx: 15,
      dy: -3,
      score: 0.8,
    });
    expect(scaleWindow(undefined, { w: 1, h: 1 }, { w: 1, h: 1 })).toBeUndefined();
  });
});
