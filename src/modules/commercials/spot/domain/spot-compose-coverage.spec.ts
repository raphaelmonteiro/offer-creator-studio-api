import { composeCoverageRegions } from './spot-compose-coverage';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';

const regionsOf = (descriptor = composeDescriptorFixture()) => composeCoverageRegions(descriptor);
const byId = (id: string) => regionsOf().find((region) => region.id === id);

describe('composeCoverageRegions (cobertura derivada dos blocos)', () => {
  it('card falado: photo no rect do card, name em y 0,381 (h 0,045) e price em y 0,426 (h 0,054), todos ligados ao card', () => {
    const cardId = COMPOSE_IDS.card(3);
    const regions = regionsOf().filter((region) => region.id.startsWith(cardId));

    expect(regions.map((region) => [region.id, region.kind, region.offerBeatId])).toEqual([
      [`${cardId}:photo`, 'photo', cardId],
      [`${cardId}:name`, 'name', cardId],
      [`${cardId}:price`, 'price', cardId],
    ]);
    expect(regions[0].box).toEqual({ x: 0.52, y: 0.3, w: 0.42, h: 0.18 });
    expect(regions[1].box).toMatchObject({ x: 0.52, w: 0.42 });
    expect(regions[1].box.y).toBeCloseTo(0.381, 10);
    expect(regions[1].box.h).toBeCloseTo(0.045, 10);
    expect(regions[2].box.y).toBeCloseTo(0.426, 10);
    expect(regions[2].box.h).toBeCloseTo(0.054, 10);
    expect(regions.every((region) => region.layer.source === 'art_pixels')).toBe(true);
  });

  it('card só na tela (spokenOrder null): as três regiões saem com offerBeatId null', () => {
    const cardId = COMPOSE_IDS.card(6);
    const regions = regionsOf().filter((region) => region.id.startsWith(cardId));

    expect(regions).toHaveLength(3);
    expect(regions.map((region) => region.offerBeatId)).toEqual([null, null, null]);
  });

  it('o logo visível vira logo e os textos visíveis viram text, no rect do elemento', () => {
    expect(byId(COMPOSE_IDS.logo)).toMatchObject({
      kind: 'logo',
      box: { x: 0.05, y: 0.03, w: 0.35, h: 0.07 },
      offerBeatId: null,
    });
    expect(byId(COMPOSE_IDS.slogan)).toMatchObject({ kind: 'text', offerBeatId: null });
    expect(byId(COMPOSE_IDS.address)).toMatchObject({ kind: 'text' });
    expect(byId(COMPOSE_IDS.validity)).toMatchObject({ kind: 'text' });
  });

  it('escondido não cobre: o telefone com visible false e o topo inteiro escondido', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'header').visible = false;

    const ids = regionsOf(descriptor).map((region) => region.id);

    expect(ids).not.toContain(COMPOSE_IDS.phone);
    expect(ids).not.toContain(COMPOSE_IDS.logo);
    expect(ids).not.toContain(COMPOSE_IDS.slogan);
    expect(ids).toContain(COMPOSE_IDS.address);
  });

  it('o bloco de ofertas escondido não gera nenhuma região de card', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'offers').visible = false;

    const kinds = new Set(regionsOf(descriptor).map((region) => region.kind));

    expect(kinds).toEqual(new Set(['logo', 'text']));
  });

  it('todos os cards visíveis geram três regiões, e os ids não se repetem', () => {
    const regions = regionsOf();

    expect(regions.filter((region) => region.kind === 'photo')).toHaveLength(6);
    expect(new Set(regions.map((region) => region.id)).size).toBe(regions.length);
  });

  it('ids estáveis: reordenar a fala e a posição dos cards não muda o id nem o offerBeatId de cada card', () => {
    const before = regionsOf();
    const descriptor = composeDescriptorFixture();
    const { cards } = composeBlock(descriptor, 'offers');
    [cards[0].spokenOrder, cards[2].spokenOrder] = [cards[2].spokenOrder, cards[0].spokenOrder];
    cards.reverse();

    const after = regionsOf(descriptor);
    const keyed = (regions: typeof before) =>
      new Map(regions.map((region) => [region.id, region.offerBeatId]));

    expect(keyed(after)).toEqual(keyed(before));
  });

  it('a mesma peça gera a mesma cobertura duas vezes (pura)', () => {
    const descriptor = composeDescriptorFixture();

    expect(composeCoverageRegions(descriptor)).toEqual(composeCoverageRegions(descriptor));
    expect(descriptor).toEqual(composeDescriptorFixture());
  });
});
