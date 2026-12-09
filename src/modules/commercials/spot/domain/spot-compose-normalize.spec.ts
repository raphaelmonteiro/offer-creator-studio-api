import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { SpotComposeCard, SpotComposeDescriptor, SpotComposeRect } from './spot-compose-descriptor';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
  composeTextElement,
} from './spot-compose-descriptor.testutil';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';
import { normalizeComposeDescriptor } from './spot-compose-normalize';

type Mutation = (descriptor: SpotComposeDescriptor) => void;

/** O descritor de teste mudado por `mutate` (o corpo como chega), depois da normalização. */
function normalized(mutate: Mutation): SpotComposeDescriptor {
  const body = composeDescriptorFixture();
  mutate(body);
  return normalizeComposeDescriptor(asDescriptorDto(body));
}

const extraText = (id: string, rect: SpotComposeRect) =>
  composeTextElement({
    id,
    kind: 'text',
    rect,
    text: 'Texto livre',
    color: '#FFFFFF',
    align: 'center',
  });

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const header = (d: SpotComposeDescriptor) => composeBlock(d, 'header');
const footer = (d: SpotComposeDescriptor) => composeBlock(d, 'footer');
const character = (d: SpotComposeDescriptor) => composeBlock(d, 'character');

describe('normalizeComposeDescriptor', () => {
  it('o descritor já normalizado volta igual, e normalizar de novo (o reenvio) dá o mesmo', () => {
    const once = normalized(() => undefined);
    expect(once).toStrictEqual(composeDescriptorFixture());
    expect(normalizeComposeDescriptor(asDescriptorDto(once))).toStrictEqual(once);
  });

  it('devolve objetos novos e não muda o corpo', () => {
    const body = composeDescriptorFixture();
    const before = JSON.stringify(body);
    const dto = asDescriptorDto(body);
    const out = normalizeComposeDescriptor(dto);
    expect(JSON.stringify(body)).toBe(before);
    expect(out.blocks[0]).not.toBe(dto.blocks[0]);
    expect(out.speech).not.toBe(dto.speech);
  });

  describe('null e ausente valem o mesmo, no primeiro corpo e no reenvio', () => {
    const missing: Array<[string, Mutation]> = [
      ['clientId', (d) => Reflect.deleteProperty(d, 'clientId')],
      ['arrangement', (d) => Reflect.deleteProperty(d, 'arrangement')],
      ['originalPrice', (d) => Reflect.deleteProperty(offers(d).cards[0], 'originalPrice')],
      ['unit', (d) => Reflect.deleteProperty(offers(d).cards[0], 'unit')],
      ['badge', (d) => Reflect.deleteProperty(offers(d).cards[1], 'badge')],
      ['spokenOrder', (d) => Reflect.deleteProperty(offers(d).cards[5], 'spokenOrder')],
      ['cut.ratio', (d) => Reflect.deleteProperty(character(d).cut, 'ratio')],
      ['cut.touches', (d) => Reflect.deleteProperty(character(d).cut, 'touches')],
    ];
    const nulled: Array<[string, Mutation]> = [
      ['clientId', (d) => (d.clientId = null)],
      ['arrangement', (d) => (d.arrangement = null)],
      ['originalPrice', (d) => (offers(d).cards[0].originalPrice = null)],
      ['unit', (d) => (offers(d).cards[0].unit = null)],
      ['badge', (d) => (offers(d).cards[1].badge = null)],
      ['spokenOrder', (d) => (offers(d).cards[5].spokenOrder = null)],
      ['cut.ratio', (d) => (character(d).cut.ratio = null)],
      ['cut.touches', (d) => (character(d).cut.touches = null)],
    ];

    it.each(missing.map(([field], i) => [field, missing[i][1], nulled[i][1]] as const))(
      '%s',
      (_field, remove, setNull) => {
        const fromMissing = normalized(remove);
        expect(fromMissing).toStrictEqual(normalized(setNull));
        expect(normalizeComposeDescriptor(asDescriptorDto(fromMissing))).toStrictEqual(fromMissing);
      },
    );

    it('o campo sem valor sai como null, não como ausente', () => {
      const out = normalized((d) => {
        Reflect.deleteProperty(d, 'clientId');
        Reflect.deleteProperty(offers(d).cards[0], 'originalPrice');
      });
      expect(out.clientId).toBeNull();
      expect(composeBlock(out, 'offers').cards[0].originalPrice).toBeNull();
    });
  });

  it('cores em maiúsculas em todo lugar que tem cor', () => {
    const out = normalized((d) => {
      Object.assign(composeBlock(d, 'background'), {
        fill: { kind: 'gradient', from: '#0e7a3b', to: '#ab12cd', angleDeg: 90 },
      });
      Object.assign(header(d), { band: { kind: 'solid', color: '#ffd60a', corners: 'rounded' } });
      Object.assign(footer(d), {
        band: { kind: 'gradient', from: '#aabbcc', to: '#ddeeff', angleDeg: 0, corners: 'square' },
      });
      offers(d).panel.color = '#ffffff';
      Object.assign(offers(d).style, {
        cardBg: '#fafafa',
        sealBg: '#d7261e',
        priceColor: '#ffe600',
      });
      Object.assign(header(d).elements[1], { color: '#abcdef' });
    });
    expect(composeBlock(out, 'background').fill).toEqual({
      kind: 'gradient',
      from: '#0E7A3B',
      to: '#AB12CD',
      angleDeg: 90,
    });
    expect(header(out).band).toEqual({ kind: 'solid', color: '#FFD60A', corners: 'rounded' });
    expect(footer(out).band).toEqual({
      kind: 'gradient',
      from: '#AABBCC',
      to: '#DDEEFF',
      angleDeg: 0,
      corners: 'square',
    });
    expect(offers(out).panel.color).toBe('#FFFFFF');
    expect(offers(out).style).toMatchObject({
      cardBg: '#FAFAFA',
      sealBg: '#D7261E',
      priceColor: '#FFE600',
    });
    expect(header(out).elements[1]).toMatchObject({ color: '#ABCDEF' });
  });

  describe('align: o padrão do tipo, gravado e devolvido', () => {
    const removeAlign = (el: object): boolean => Reflect.deleteProperty(el, 'align');

    it('slogan right, texto livre do cabeçalho center, endereço, telefone, validade e texto do rodapé left', () => {
      const out = normalized((d) => {
        header(d).elements.push(extraText(COMPOSE_IDS.card(20), header(d).elements[1].rect));
        footer(d).elements.push(extraText(COMPOSE_IDS.card(21), footer(d).elements[0].rect));
        [...header(d).elements, ...footer(d).elements].forEach(removeAlign);
      });
      expect(header(out).elements.map((el) => ('align' in el ? el.align : 'sem align'))).toEqual([
        'sem align',
        'right',
        'center',
      ]);
      expect(footer(out).elements.map((el) => ('align' in el ? el.align : 'sem align'))).toEqual([
        'left',
        'left',
        'left',
        'left',
      ]);
    });

    it('o align que veio é mantido, e o logo continua sem align', () => {
      const out = normalized((d) => Object.assign(header(d).elements[1], { align: 'left' }));
      expect(header(out).elements[1]).toMatchObject({ align: 'left' });
      expect(header(out).elements[0]).toStrictEqual(
        composeDescriptorFixture().blocks[1]['elements'][0],
      );
    });
  });

  it('preço normalizado para "24,90"; o que não é preço fica como veio, aparado, para a regra recusar', () => {
    const out = normalized((d) => {
      Object.assign(offers(d).cards[0], { price: ' 24.9 ', originalPrice: '30' });
      offers(d).cards[1].price = 'abc ';
    });
    expect(offers(out).cards[0]).toMatchObject({ price: '24,90', originalPrice: '30,00' });
    expect(offers(out).cards[1].price).toBe('abc');
  });

  it('textos aparados, e unidade e selo em branco viram null', () => {
    const out = normalized((d) => {
      Object.assign(offers(d).cards[0], { name: '  Arroz 5kg ', unit: '   ', badge: ' Oferta ' });
      Object.assign(header(d).elements[1], { text: ' Ofertas ' });
      d.speech.opening.text = '  Olá!  ';
    });
    expect(offers(out).cards[0]).toMatchObject({ name: 'Arroz 5kg', unit: null, badge: 'Oferta' });
    expect(header(out).elements[1]).toMatchObject({ text: 'Ofertas' });
    expect(out.speech.opening.text).toBe('Olá!');
  });

  describe('espaços das pontas e vazio que vira null (D-37)', () => {
    it('a validade do rodapé, o fechamento, o prompt do fundo e a unidade preenchida perdem os espaços das pontas', () => {
      const out = normalized((d) => {
        Object.assign(footer(d).elements[2], { text: 'Ofertas válidas de 02/12 a 06/12 ' });
        d.speech.closing.text = 'Corre pro Bom Preço! ';
        composeBlock(d, 'background').ai.prompt = ' Raios de sol verdes ';
        offers(d).cards[0].unit = ' pct ';
      });

      expect(footer(out).elements[2]).toMatchObject({ text: 'Ofertas válidas de 02/12 a 06/12' });
      expect(out.speech.closing.text).toBe('Corre pro Bom Preço!');
      expect(composeBlock(out, 'background').ai.prompt).toBe('Raios de sol verdes');
      expect(offers(out).cards[0].unit).toBe('pct');
    });

    const blanks: Mutation = (d) => {
      Object.assign(offers(d).cards[0], { unit: '', originalPrice: '' });
      Object.assign(offers(d).cards[1], { badge: '   ', originalPrice: '   ' });
    };
    const nulls: Mutation = (d) => {
      Object.assign(offers(d).cards[0], { unit: null, originalPrice: null });
      Object.assign(offers(d).cards[1], { badge: null, originalPrice: null });
    };

    it('unidade "", selo "   " e preço "de" "" e "   " viram null, como se viessem null', () => {
      const out = normalized(blanks);

      expect(offers(out).cards[0]).toMatchObject({ unit: null, originalPrice: null });
      expect(offers(out).cards[1]).toMatchObject({ badge: null, originalPrice: null });
      expect(out).toStrictEqual(normalized(nulls));
    });

    it('normalizar de novo a saída dos vazios dá o mesmo descritor (o reenvio)', () => {
      const once = normalized(blanks);

      expect(normalizeComposeDescriptor(asDescriptorDto(once))).toStrictEqual(once);
    });

    it('o que a gravação não muda: o espaço do meio do nome e as maiúsculas e minúsculas dos textos', () => {
      const out = normalized((d) => {
        offers(d).cards[4].name = 'ARROZ Tipo 1  5kg';
        Object.assign(header(d).elements[1], { text: 'ofertas que cabem no bolso' });
      });

      expect(offers(out).cards[4].name).toBe('ARROZ Tipo 1  5kg');
      expect(header(out).elements[1]).toMatchObject({ text: 'ofertas que cabem no bolso' });
    });
  });

  it('o corte guarda o blockId só na borda de bloco, e a ordem dos blocos não muda', () => {
    const block = normalized(
      (d) =>
        (character(d).cut.touches = {
          kind: 'block_edge',
          edge: 'top',
          blockId: COMPOSE_IDS.footer,
        }),
    );
    expect(character(block).cut.touches).toStrictEqual({
      kind: 'block_edge',
      edge: 'top',
      blockId: COMPOSE_IDS.footer,
    });
    const piece = normalized(
      (d) => (character(d).cut.touches = { kind: 'piece_edge', edge: 'bottom' }),
    );
    expect(character(piece).cut.touches).toStrictEqual({ kind: 'piece_edge', edge: 'bottom' });
    expect(piece.blocks.map((b) => b.type)).toEqual([
      'background',
      'header',
      'offers',
      'footer',
      'character',
    ]);
  });
});

describe('normalizeComposeDescriptor: ajuste manual dos cards', () => {
  const adjust = { badge: { x: 0.5, y: 0.1, s: 1.2 }, photo: { zoom: 1.4 } };

  it('guarda o ajuste do card e o geral como objetos simples, e o reenvio dá o mesmo', () => {
    const once = normalized((d) => {
      offers(d).cards[0].adjust = adjust;
      offers(d).style.layout = { name: { x: 0, y: 0.8, w: 1 } };
    });

    expect(offers(once).cards[0].adjust).toStrictEqual(adjust);
    expect(offers(once).style.layout).toStrictEqual({ name: { x: 0, y: 0.8, w: 1 } });
    expect(normalizeComposeDescriptor(asDescriptorDto(once))).toStrictEqual(once);
  });

  it('sem ajuste, o descritor não ganha chave nova', () => {
    const once = normalized(() => undefined);

    expect(offers(once).cards[0]).not.toHaveProperty('adjust');
    expect(offers(once).style).not.toHaveProperty('layout');
  });
});

describe('normalizeComposeDescriptor: cópias de imagens do card', () => {
  const withCopies =
    (position: number, imageCopies: SpotComposeCard['imageCopies']): Mutation =>
    (d) =>
      (offers(d).cards[position].imageCopies = imageCopies);

  it('Duas cópias lado a lado: devolve { count: 2 } sem stacked, e o reenvio dá o mesmo', () => {
    const once = normalized(withCopies(1, { count: 2 }));

    expect(offers(once).cards[1].imageCopies).toStrictEqual({ count: 2 });
    expect(offers(once).cards[1].imageCopies).not.toHaveProperty('stacked');
    expect(normalizeComposeDescriptor(asDescriptorDto(once))).toStrictEqual(once);
  });

  it('Três cópias empilhadas: o objeto sai como veio e os outros cards não ganham o campo', () => {
    const once = normalized(withCopies(2, { count: 3, stacked: true }));

    expect(offers(once).cards[2].imageCopies).toStrictEqual({ count: 3, stacked: true });
    expect(offers(once).cards[2].rect).toStrictEqual(
      offers(composeDescriptorFixture()).cards[2].rect,
    );
    const others = offers(once).cards.filter((_, position) => position !== 2);
    expect(others.some((card) => 'imageCopies' in card)).toBe(false);
    expect(normalizeComposeDescriptor(asDescriptorDto(once))).toStrictEqual(once);
  });

  it('devolve um objeto novo, não a instância do DTO', () => {
    const body = composeDescriptorFixture();
    withCopies(0, { count: 2, stacked: true })(body);
    const dto = asDescriptorDto(body);
    const out = normalizeComposeDescriptor(dto);

    expect(offers(out).cards[0].imageCopies).toStrictEqual({ count: 2, stacked: true });
    expect(offers(out).cards[0].imageCopies).not.toBe(
      offers(dto as unknown as SpotComposeDescriptor).cards[0].imageCopies,
    );
  });

  it('Peça sem o campo: a chave não existe em card nenhum e o hash é o do descritor de antes', () => {
    const once = normalized(() => undefined);

    expect(offers(once).cards.some((card) => 'imageCopies' in card)).toBe(false);
    expect(composeDescriptorHash(once)).toBe(composeDescriptorHash(composeDescriptorFixture()));
  });
});
