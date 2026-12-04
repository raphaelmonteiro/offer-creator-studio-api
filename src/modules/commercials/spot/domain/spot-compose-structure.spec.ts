import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { SPOT_COMPOSE_DOCUMENT_INVALID, SpotComposeInvalidError } from './spot-compose-errors';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
  composeTextElement,
} from './spot-compose-descriptor.testutil';
import { SpotComposeDescriptor } from './spot-compose-descriptor';
import { assertComposeStructure } from './spot-compose-structure';

type Mutation = (descriptor: SpotComposeDescriptor) => void;

/** O descritor de teste mudado por `mutate`; devolve o caminho recusado (`null` quando passa). */
function refusedPath(mutate: Mutation): string | null {
  const descriptor = composeDescriptorFixture();
  mutate(descriptor);
  try {
    assertComposeStructure(asDescriptorDto(descriptor));
    return null;
  } catch (err) {
    if (!(err instanceof SpotComposeInvalidError)) throw err;
    return err.path;
  }
}

const header = (d: SpotComposeDescriptor) => composeBlock(d, 'header');
const footer = (d: SpotComposeDescriptor) => composeBlock(d, 'footer');
const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const background = (d: SpotComposeDescriptor) => composeBlock(d, 'background');
const character = (d: SpotComposeDescriptor) => composeBlock(d, 'character');
const slogan = (d: SpotComposeDescriptor) => header(d).elements[1];
const address = (d: SpotComposeDescriptor) => footer(d).elements[0];

describe('assertComposeStructure (400 SPOT_COMPOSE_DOCUMENT_INVALID)', () => {
  it('o descritor de teste (grade com personagem no rodapé) passa', () => {
    expect(refusedPath(() => undefined)).toBeNull();
  });

  it('o código do 400 é o do contrato', () => {
    expect(SPOT_COMPOSE_DOCUMENT_INVALID).toBe('SPOT_COMPOSE_DOCUMENT_INVALID');
  });

  describe.each<[string, Mutation, string]>([
    [
      'dois fundos',
      (d) => d.blocks.push({ ...background(d), id: COMPOSE_IDS.logo, z: -1 }),
      'blocks[5].type',
    ],
    ['sem fundo', (d) => d.blocks.splice(0, 1), 'blocks'],
    [
      'dois topos',
      (d) => d.blocks.push({ ...header(d), id: COMPOSE_IDS.logo, z: 9, elements: [] }),
      'blocks[5].type',
    ],
    [
      'dois personagens',
      (d) => d.blocks.push({ ...character(d), id: COMPOSE_IDS.logo, z: 9 }),
      'blocks[5].type',
    ],
  ])('tipos de bloco: %s', (_name, mutate, path) => {
    it(`recusa em ${path}`, () => expect(refusedPath(mutate)).toBe(path));
  });

  describe.each<[string, Mutation, string]>([
    [
      'id de card igual ao de um elemento',
      (d) => (offers(d).cards[0].id = COMPOSE_IDS.logo),
      'blocks[2].cards[0].id',
    ],
    [
      'id de elemento igual ao de um bloco',
      (d) => (slogan(d).id = COMPOSE_IDS.header),
      'blocks[1].elements[1].id',
    ],
    ['dois blocos com o mesmo id', (d) => (character(d).id = COMPOSE_IDS.footer), 'blocks[4].id'],
    ['z repetido', (d) => (footer(d).z = 2), 'blocks[3].z'],
    ['fundo que não é o menor z', (d) => (background(d).z = 12), 'blocks[0].z'],
  ])('ids e z: %s', (_name, mutate, path) => {
    it(`recusa em ${path}`, () => expect(refusedPath(mutate)).toBe(path));
  });

  describe.each<[string, Mutation, string]>([
    ['fundo que não cobre a peça', (d) => (background(d).rect.w = 0.9), 'blocks[0].rect'],
    ['fundo deslocado', (d) => (background(d).rect.x = 0.05), 'blocks[0].rect'],
    ['fundo escondido', (d) => (background(d).visible = false), 'blocks[0].visible'],
    [
      'fundo gerado que não está na lista de gerados',
      (d) => (background(d).fill = { kind: 'ai', imageId: COMPOSE_IDS.image(1) }),
      'blocks[0].fill.imageId',
    ],
  ])('fundo: %s', (_name, mutate, path) => {
    it(`recusa em ${path}`, () => expect(refusedPath(mutate)).toBe(path));
  });

  it('o fundo gerado que está na lista de gerados passa', () => {
    const path = refusedPath((d) => {
      background(d).fill = { kind: 'ai', imageId: COMPOSE_IDS.image(1) };
      background(d).ai.generatedIds = [COMPOSE_IDS.image(1)];
    });
    expect(path).toBeNull();
  });

  describe.each<[string, Mutation, string]>([
    [
      'endereço no topo',
      (d) => (header(d).elements[1].kind = 'address'),
      'blocks[1].elements[1].kind',
    ],
    [
      'slogan no rodapé',
      (d) => (footer(d).elements[1].kind = 'slogan'),
      'blocks[3].elements[1].kind',
    ],
    ['dois logos', (d) => (header(d).elements[1].kind = 'logo'), 'blocks[1].elements[1].kind'],
    [
      'dois endereços',
      (d) => (footer(d).elements[1].kind = 'address'),
      'blocks[3].elements[1].kind',
    ],
  ])('elementos por tipo: %s', (_name, mutate, path) => {
    it(`recusa em ${path}`, () => expect(refusedPath(mutate)).toBe(path));
  });

  it('até 3 textos livres no topo passam e o quarto não', () => {
    const withTexts =
      (count: number): Mutation =>
      (d) => {
        const { rect } = slogan(d);
        header(d).elements = [header(d).elements[0]];
        for (let i = 0; i < count; i++) {
          header(d).elements.push(
            composeTextElement({
              id: COMPOSE_IDS.card(20 + i),
              kind: 'text',
              rect,
              text: 'Texto livre',
              color: '#FFFFFF',
              align: 'center',
            }),
          );
        }
      };
    expect(refusedPath(withTexts(3))).toBeNull();
    expect(refusedPath(withTexts(4))).toBe('blocks[1].elements[4].kind');
  });

  describe.each<[string, Mutation, string]>([
    [
      'logo com texto',
      (d) => Object.assign(header(d).elements[0], { text: 'x' }),
      'blocks[1].elements[0].text',
    ],
    [
      'logo com cor',
      (d) => Object.assign(header(d).elements[0], { color: '#FFFFFF' }),
      'blocks[1].elements[0].color',
    ],
    [
      'logo com tamanho',
      (d) => Object.assign(header(d).elements[0], { size: 'M' }),
      'blocks[1].elements[0].size',
    ],
    [
      'logo com align',
      (d) => Object.assign(header(d).elements[0], { align: 'left' }),
      'blocks[1].elements[0].align',
    ],
    [
      'logo com align nulo',
      (d) => Object.assign(header(d).elements[0], { align: null }),
      'blocks[1].elements[0].align',
    ],
    [
      'texto sem texto',
      (d) => Reflect.deleteProperty(slogan(d), 'text'),
      'blocks[1].elements[1].text',
    ],
    [
      'texto sem cor',
      (d) => Reflect.deleteProperty(slogan(d), 'color'),
      'blocks[1].elements[1].color',
    ],
    [
      'texto sem tamanho',
      (d) => Reflect.deleteProperty(slogan(d), 'size'),
      'blocks[1].elements[1].size',
    ],
    [
      'slogan de 61 caracteres',
      (d) => Object.assign(slogan(d), { text: 'a'.repeat(61) }),
      'blocks[1].elements[1].text',
    ],
    [
      'slogan com 59 letras e 2 espaços no fim (61 caracteres: o limite conta os espaços, antes da normalização)',
      (d) => Object.assign(slogan(d), { text: `${'a'.repeat(59)}  ` }),
      'blocks[1].elements[1].text',
    ],
    [
      'telefone de 21 caracteres',
      (d) => Object.assign(footer(d).elements[1], { text: '1'.repeat(21) }),
      'blocks[3].elements[1].text',
    ],
    ['align nulo', (d) => Object.assign(slogan(d), { align: null }), 'blocks[1].elements[1].align'],
    [
      'align desconhecido',
      (d) => Object.assign(address(d), { align: 'middle' }),
      'blocks[3].elements[0].align',
    ],
  ])('elementos: %s', (_name, mutate, path) => {
    it(`recusa em ${path}`, () => expect(refusedPath(mutate)).toBe(path));
  });

  it.each([
    ['quebra de linha', 'Ofertas que\ncabem'],
    ['retorno de carro', 'Ofertas\rque'],
    ['tabulação', 'Ofertas\tque'],
    ['o caractere nulo', 'Ofertas\x00que'],
    ['o controle U+007F', 'Ofertas\x7fque'],
  ])('o slogan com %s é recusado no texto do slogan', (_name, text) => {
    expect(refusedPath((d) => Object.assign(slogan(d), { text }))).toBe(
      'blocks[1].elements[1].text',
    );
  });

  it.each([
    ['endereço', 0],
    ['telefone', 1],
    ['validade', 2],
  ])('o %s com quebra de linha é recusado no texto dele', (_name, index) => {
    const path = refusedPath((d) => Object.assign(footer(d).elements[index], { text: 'a\nb' }));
    expect(path).toBe(`blocks[3].elements[${index}].text`);
  });

  it('endereço de 80 caracteres, slogan de 60 e align ausente passam', () => {
    const path = refusedPath((d) => {
      Object.assign(address(d), { text: 'a'.repeat(80) });
      Object.assign(slogan(d), { text: 'b'.repeat(60) });
      Reflect.deleteProperty(address(d), 'align');
    });
    expect(path).toBeNull();
  });

  describe.each<[string, Mutation, string]>([
    [
      'ordem repetida',
      (d) => (offers(d).cards[1].spokenOrder = 1),
      'blocks[2].cards[1].spokenOrder',
    ],
    [
      'ordem com buraco',
      (d) => (offers(d).cards[4].spokenOrder = 7),
      'blocks[2].cards[4].spokenOrder',
    ],
    [
      'ordem que não começa em 1',
      (d) => offers(d).cards.forEach((card) => card.spokenOrder !== null && card.spokenOrder++),
      'blocks[2].cards[0].spokenOrder',
    ],
  ])('ordem de fala: %s', (_name, mutate, path) => {
    it(`recusa em ${path}`, () => expect(refusedPath(mutate)).toBe(path));
  });

  it('cards sem ordem (todos "só na tela") e a lista vazia passam', () => {
    expect(
      refusedPath((d) => offers(d).cards.forEach((card) => (card.spokenOrder = null))),
    ).toBeNull();
    expect(refusedPath((d) => (offers(d).cards = []))).toBeNull();
  });

  describe.each<[string, Mutation, string | null]>([
    [
      'corte na borda de outro bloco que existe',
      (d) =>
        (character(d).cut.touches = {
          kind: 'block_edge',
          edge: 'top',
          blockId: COMPOSE_IDS.footer,
        }),
      null,
    ],
    [
      'corte na borda da peça',
      (d) => (character(d).cut.touches = { kind: 'piece_edge', edge: 'bottom' }),
      null,
    ],
    [
      'corte em bloco que não existe',
      (d) =>
        (character(d).cut.touches = { kind: 'block_edge', edge: 'top', blockId: COMPOSE_IDS.logo }),
      'blocks[4].cut.touches.blockId',
    ],
    [
      'corte no próprio personagem',
      (d) =>
        (character(d).cut.touches = {
          kind: 'block_edge',
          edge: 'top',
          blockId: COMPOSE_IDS.character,
        }),
      'blocks[4].cut.touches.blockId',
    ],
    [
      'corte na borda da peça com blockId',
      (d) =>
        (character(d).cut.touches = {
          kind: 'piece_edge',
          edge: 'top',
          blockId: COMPOSE_IDS.footer,
        }),
      'blocks[4].cut.touches.blockId',
    ],
  ])('corte do personagem: %s', (_name, mutate, path) => {
    it(path ? `recusa em ${path}` : 'passa', () => expect(refusedPath(mutate)).toBe(path));
  });
});
