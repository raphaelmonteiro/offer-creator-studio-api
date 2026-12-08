import { composeCoverageRegions } from './spot-compose-coverage';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { placedCopy } from './spot-compose-image-copies.testutil';
import { composedSpeechLines } from './spot-compose-speech';
import { buildComposedSpotDocument, SpotComposedDocumentInput } from './spot-composed-document';
import {
  COMPOSED_ASSETS,
  COMPOSED_CHARACTER,
  composedInputOf,
} from './spot-composed-document.testutil';
import { SpotRuleError } from './spot-errors';

const build = (descriptor: SpotComposeDescriptor, over: Partial<SpotComposedDocumentInput> = {}) =>
  buildComposedSpotDocument(composedInputOf(descriptor, over));

/** O descritor de teste com a fala em ordem diferente da dos cards: o 2.º card fala em 5.º lugar e o 5.º em 2.º. */
function reorderedSpeech(): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  const { cards } = composeBlock(descriptor, 'offers');
  cards[1].spokenOrder = 5;
  cards[4].spokenOrder = 2;
  return descriptor;
}

describe('buildComposedSpotDocument: Grade com 5 faladas', () => {
  const descriptor = reorderedSpeech();
  const { title, document } = build(descriptor);

  it('v3 com art.kind composed, o plano de trás em assetId e o resto em art.composed', () => {
    expect(document.schemaVersion).toBe(3);
    expect(document.art).toEqual({
      kind: 'composed',
      assetId: COMPOSED_ASSETS.backAssetId,
      sourceArt: null,
      widthPx: 1080,
      heightPx: 1920,
      aspectRatio: '9:16',
      hash: COMPOSED_ASSETS.flatHash,
      composed: {
        draftId: '00000000-0000-4000-8000-0000000000d1',
        descriptor,
        descriptorHash: 'd'.repeat(64),
        foregroundAssetId: null,
        flatAssetId: COMPOSED_ASSETS.flatAssetId,
        estimate: { usd: 1.24, durationS: 24 },
      },
    });
  });

  it('over_art, composite, tier e gesto do rascunho, personagem como veio e o acabamento de hoje; o título é o do rascunho', () => {
    expect(document).toMatchObject({
      mode: 'over_art',
      contextSource: 'composite',
      tier: 'economico',
      character: COMPOSED_CHARACTER,
      plan: { preset: 'apresenta', candidatesPerRound: 1 },
      coverageMoments: [],
      finish: {
        vignette: false,
        backgroundPreset: 'none',
        channel: null,
        music: false,
        captions: false,
      },
    });
    expect(title).toBe('Ofertas da semana 49');
  });

  it('5 ofertas na ordem da fala, cada uma com o id do card no beat, e a abertura antes e o fechamento depois', () => {
    expect(document.beats.map((beat) => beat.kind)).toEqual([
      'opening',
      'offer',
      'offer',
      'offer',
      'offer',
      'offer',
      'closing',
    ]);
    const offers = document.beats.filter((beat) => beat.kind === 'offer');
    expect(offers.map((beat) => beat.id)).toEqual([
      COMPOSE_IDS.card(1),
      COMPOSE_IDS.card(5),
      COMPOSE_IDS.card(3),
      COMPOSE_IDS.card(4),
      COMPOSE_IDS.card(2),
    ]);
    expect(document.beats[0]).toMatchObject({ text: descriptor.speech.opening.text });
    expect(document.beats[6]).toMatchObject({ text: descriptor.speech.closing.text });
  });

  it('o texto falado de cada oferta é o de composedSpeechLines, e o snapshot guarda nome, preços, unidade e foto', () => {
    const lines = composedSpeechLines(descriptor).filter((line) => line.kind === 'offer');
    const offers = document.beats.filter((beat) => beat.kind === 'offer');
    expect(offers.map((beat) => beat.spoken)).toEqual(lines.map((line) => line.text));
    expect(offers[0]).toEqual({
      id: COMPOSE_IDS.card(1),
      kind: 'offer',
      source: 'typed',
      productId: null,
      galleryImageId: COMPOSE_IDS.image(1),
      snapshot: {
        name: 'Papel Higiênico 12 rolos',
        price: '18,90',
        originalPrice: '22,90',
        unit: 'pct',
        imageUrl: `/uploads/g/${COMPOSE_IDS.card(1)}.jpg`,
      },
      spoken: lines[0].text,
    });
  });

  it('cobertura derivada da 56: as 3 regiões dos 6 cards e os 4 elementos visíveis, source layout, confirmada, sem detecção', () => {
    expect(document.coverage.status).toBe('confirmed');
    expect(document.coverage.source).toBe('layout');
    expect(document.coverage.regions).toEqual(composeCoverageRegions(descriptor));
    expect(document.coverage.regions).toHaveLength(6 * 3 + 4);
    expect(document.coverage).not.toHaveProperty('characterBox');
  });

  it('toda região ligada a uma oferta aponta para um beat que existe, e o card "só na tela" não aponta para nenhum', () => {
    const offerIds = new Set(
      document.beats.filter((beat) => beat.kind === 'offer').map((beat) => beat.id),
    );
    const linked = document.coverage.regions.filter((region) => region.offerBeatId !== null);
    expect(linked).toHaveLength(5 * 3);
    expect(linked.every((region) => offerIds.has(region.offerBeatId))).toBe(true);
    const screenOnly = document.coverage.regions.filter((region) =>
      region.id.startsWith(`${COMPOSE_IDS.card(6)}:`),
    );
    expect(screenOnly.map((region) => region.offerBeatId)).toEqual([null, null, null]);
  });

  it('região = o retângulo do personagem, que está inteiro dentro do quadro', () => {
    const { x, y, w, h } = document.region;
    expect([x, y, w, h].map((value) => Math.round(value * 1e6) / 1e6)).toEqual([
      0.05, 0.82, 0.17, 0.18,
    ]);
  });
});

describe('buildComposedSpotDocument: bordas e variações', () => {
  it('abertura vazia, mesmo com sloganInOpening ligado: sem beat de abertura, a fala começa na primeira oferta e o fechamento segue', () => {
    const descriptor = composeDescriptorFixture();
    descriptor.speech.opening.text = '   ';
    expect(composeBlock(descriptor, 'header').sloganInOpening).toBe(true);
    expect(build(descriptor).document.beats.map((beat) => beat.kind)).toEqual([
      'offer',
      'offer',
      'offer',
      'offer',
      'offer',
      'closing',
    ]);
  });

  it('personagem passando da borda de baixo: a região é só a parte dentro do quadro', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').rect = { x: 0.05, y: 0.9, w: 0.17, h: 0.18 };
    const { y, h } = build(descriptor).document.region;
    expect([Math.round(y * 1e6) / 1e6, Math.round(h * 1e6) / 1e6]).toEqual([0.9, 0.1]);
  });

  it('personagem passando das bordas de cima e da esquerda: corta nas duas, e a largura e a altura diminuem juntas', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').rect = { x: -0.1, y: -0.2, w: 0.4, h: 0.5 };
    const { x, y, w, h } = build(descriptor).document.region;
    expect([x, y, Math.round(w * 1e6) / 1e6, Math.round(h * 1e6) / 1e6]).toEqual([0, 0, 0.3, 0.3]);
  });

  it('personagem todo fora do quadro (ou sem o bloco): a criação não monta o documento, 422 SPOT_COMPOSE_NOT_READY', () => {
    const outside = composeDescriptorFixture();
    composeBlock(outside, 'character').rect = { x: 1.1, y: 0.2, w: 0.2, h: 0.2 };
    const without = composeDescriptorFixture();
    without.blocks = without.blocks.filter((block) => block.type !== 'character');
    for (const descriptor of [outside, without]) {
      expect(() => build(descriptor)).toThrow(SpotRuleError);
      expect(() => build(descriptor)).toThrow(
        'A peça tem pendências. Resolva-as para criar o vídeo.',
      );
    }
  });

  it('4:5 com um card falado e a foto que não está no mapa: 1080 × 1350, uma oferta e imageUrl null', () => {
    const descriptor = { ...composeDescriptorFixture(), format: '4:5' as const };
    composeBlock(descriptor, 'offers').cards.forEach((card) => {
      if (card.spokenOrder !== 1) card.spokenOrder = null;
    });
    const { document } = build(descriptor, { imageUrls: new Map() });
    expect(document.art).toMatchObject({ widthPx: 1080, heightPx: 1350, aspectRatio: '4:5' });
    const offers = document.beats.filter((beat) => beat.kind === 'offer');
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ snapshot: { imageUrl: null } });
  });

  it('plano da frente: foregroundAssetId e flatAssetId diferentes do assetId, e Premium e o gesto do rascunho', () => {
    const { document } = build(composeDescriptorFixture(), {
      draft: { id: 'x', title: 'T', tier: 'premium', preset: 'comemora' },
      art: { ...COMPOSED_ASSETS, foregroundAssetId: 'front-id', flatAssetId: 'flat-id' },
    });
    expect(document.art.composed).toMatchObject({
      foregroundAssetId: 'front-id',
      flatAssetId: 'flat-id',
    });
    expect(document.art.assetId).toBe(COMPOSED_ASSETS.backAssetId);
    expect(document).toMatchObject({ tier: 'premium', plan: { preset: 'comemora' } });
  });

  it('o descritor do documento é uma cópia: mudar o rascunho depois não muda o spot', () => {
    const descriptor = composeDescriptorFixture();
    const { document } = build(descriptor);
    composeBlock(descriptor, 'offers').cards[0].price = '99,99';
    descriptor.speech.opening.text = 'outra';
    expect(composeBlock(document.art.composed.descriptor, 'offers').cards[0].price).toBe('18,90');
    expect(document.art.composed.descriptor.speech.opening.text).not.toBe('outra');
  });

  it('Criar o vídeo com cópias soltas: o descritor congelado guarda o placed do card e nenhum placed nos outros', () => {
    const descriptor = composeDescriptorFixture();
    const cards = composeBlock(descriptor, 'offers').cards;
    cards[1].imageCopies = { count: 3, placed: [placedCopy(2, 0.55, 0.6, 0.35)] };
    cards[2].imageCopies = { count: 2 };
    const { document } = build(descriptor);
    const frozen = composeBlock(document.art.composed.descriptor, 'offers').cards;

    expect(frozen[1].imageCopies).toEqual({
      count: 3,
      placed: [{ index: 2, x: 0.55, y: 0.6, w: 0.35 }],
    });
    expect(frozen[2].imageCopies).toEqual({ count: 2 });
    expect(frozen.filter((_, position) => ![1, 2].includes(position))).toEqual(
      cards.filter((_, position) => ![1, 2].includes(position)),
    );
    expect(frozen.some((card, position) => position !== 1 && card.imageCopies?.placed)).toBe(false);

    cards[1].imageCopies.placed[0].x = 0.99;
    expect(frozen[1].imageCopies.placed[0].x).toBe(0.55);
  });

  it('ofertas escondidas: sem beat de oferta e sem região de card; o topo e o rodapé seguem na cobertura', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'offers').visible = false;
    const { document } = build(descriptor);
    expect(document.beats.filter((beat) => beat.kind === 'offer')).toEqual([]);
    expect(document.coverage.regions.map((region) => region.kind)).toEqual([
      'logo',
      'text',
      'text',
      'text',
    ]);
  });
});
