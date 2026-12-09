import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { SaveSpotComposeDraftDto, ValidateSpotComposeDto } from './spot-compose-draft.dto';
import type { SpotComposeOffersBlockDto } from './spot-compose-offers-block.dto';
import { SpotComposePlacedCopyDto } from './spot-compose-placed-copy.dto';
import {
  bodyWithImageCopies,
  CARD_PATH,
  expectRefusedAt,
  imageCopiesErrors,
} from './spot-compose-image-copies.dto.testutil';
import { clone, pipeErrors, throughPipe } from './spot-compose-dto.testutil';

const PLACED_PATH = `${CARD_PATH}.imageCopies.placed`;
const copy = (index: number, x = 0.1, y = 0.1, w = 0.3) => ({ index, x, y, w });
const withPlaced = (placed: unknown, count = 3) => ({ count, placed });

/** Toda mensagem começa pelo caminho da entrada `k` da lista, e alguma cita o campo recusado. */
function expectRefusedAtEntry(messages: string[], k: number, field: string): void {
  expectRefusedAt(messages, field);
  expect(messages.every((m) => m.startsWith(`${PLACED_PATH}.${k}`))).toBe(true);
}

describe('SpotComposePlacedCopyDto: o campo imageCopies.placed do card (400)', () => {
  it('Uma cópia solta: aceita a lista, e o card a guarda como instâncias do DTO', async () => {
    const body = bodyWithImageCopies(withPlaced([copy(1, 0.55, 0.6, 0.35)]));
    expect(await pipeErrors(ValidateSpotComposeDto, body)).toEqual([]);

    const result = await throughPipe<ValidateSpotComposeDto>(ValidateSpotComposeDto, body);
    const offers = result.ok && (result.value.document.blocks[2] as SpotComposeOffersBlockDto);
    const placed = offers && offers.cards[0].imageCopies?.placed;
    expect(placed?.[0]).toBeInstanceOf(SpotComposePlacedCopyDto);
    expect(placed).toEqual([{ index: 1, x: 0.55, y: 0.6, w: 0.35 }]);
  });

  it('Várias cópias soltas na ordem, até as seis, e nos extremos do intervalo', async () => {
    const six = [0, 1, 2, 3, 4, 5].map((index) => copy(index, 0.05 * index, 0.05, 0.2));
    expect(await imageCopiesErrors({ count: 6, stacked: true, placed: six })).toEqual([]);
    expect(await imageCopiesErrors(withPlaced([copy(0, 0, 0, 1)], 2))).toEqual([]);
    expect(await imageCopiesErrors(withPlaced([copy(0, 0.9, 1, 0.1)]))).toEqual([]);
  });

  it.each([
    ['lista vazia', []],
    ['null', null],
  ])(
    'Lista vazia ou nula: placed %s é 400 na primeira gravação e no reenvio do mesmo corpo',
    async (_label, placed) => {
      const body = {
        mutationId: '11111111-1111-4111-8111-111111111111',
        expectedRevision: 3,
        title: 'Ofertas da semana 49',
        tier: 'economico',
        preset: 'comemora',
        ...bodyWithImageCopies(withPlaced(placed)),
      };
      const first = await pipeErrors(SaveSpotComposeDraftDto, body);
      const again = await pipeErrors(SaveSpotComposeDraftDto, body);

      expect(first.length).toBeGreaterThan(0);
      expectRefusedAt(first, 'placed');
      expect(again).toEqual(first);
    },
  );

  it('lista com mais de seis entradas é 400', async () => {
    const seven = [0, 1, 2, 3, 4, 5, 5].map((index) => copy(index));
    expect(await imageCopiesErrors({ count: 6, placed: seven })).not.toEqual([]);
  });

  it.each([
    ['3 com count 3 (a cópia 4 não existe)', [copy(3)]],
    ['-1', [copy(-1)]],
    ['1.5', [copy(1.5)]],
    ['"1" em texto', [{ ...copy(1), index: '1' }]],
    ['6 com count 3', [copy(6)]],
  ])('Índice fora da regra: index %s é 400 na entrada 0', async (_label, placed) => {
    expectRefusedAtEntry(await imageCopiesErrors(withPlaced(placed)), 0, 'index');
  });

  it('Índice fora da regra: index repetido e index fora de ordem são 400 na entrada que desobedece', async () => {
    expectRefusedAtEntry(await imageCopiesErrors(withPlaced([copy(1), copy(1)])), 1, 'index');
    expectRefusedAtEntry(await imageCopiesErrors(withPlaced([copy(2), copy(1)])), 1, 'index');
  });

  it.each([
    ['x -0,1', { x: -0.1 }, 'x'],
    ['x acima de 1', { x: 1.1 }, 'x'],
    ['y -0,1', { y: -0.1 }, 'y'],
    ['y 1,1', { y: 1.1 }, 'y'],
    ['w 0,09', { w: 0.09 }, 'w'],
    ['w 1,2', { w: 1.2 }, 'w'],
    ['x "0.5" em texto', { x: '0.5' }, 'x'],
    ['y "0.5" em texto', { y: '0.5' }, 'y'],
    ['w "0.5" em texto', { w: '0.5' }, 'w'],
    ['w NaN', { w: Number.NaN }, 'w'],
  ])(
    'Posição ou largura fora do intervalo: %s é 400 com o caminho do campo',
    async (_label, over, field) => {
      const messages = await imageCopiesErrors(withPlaced([{ ...copy(0), ...over }]));

      expectRefusedAt(messages, `placed.0.${field}`);
      expect(messages.every((m) => m.startsWith(`${PLACED_PATH}.0.`))).toBe(true);
      expect(messages.some((m) => m.startsWith(`${PLACED_PATH}.0.${field} `))).toBe(true);
    },
  );

  it('Posição ou largura fora do intervalo: x 0,7 com w 0,4 passa da borda e é 400 em w; x 0,6 com w 0,4 passa', async () => {
    expectRefusedAt(await imageCopiesErrors(withPlaced([copy(0, 0.7, 0.1, 0.4)])), `placed.0.w`);
    expect(await imageCopiesErrors(withPlaced([copy(0, 0.6, 0.1, 0.4)]))).toEqual([]);
    expect(await imageCopiesErrors(withPlaced([copy(0, 0.7, 0.1, 0.3)]))).toEqual([]);
    // Só o ponto flutuante passa: 1e-6 de folga na soma, não um pedaço de card.
    expect(await imageCopiesErrors(withPlaced([copy(0, 0.7, 0.1, 0.3 + 5e-7)]))).toEqual([]);
    expect(await imageCopiesErrors(withPlaced([copy(0, 0.7, 0.1, 0.3 + 2e-6)]))).not.toEqual([]);
  });

  it.each([
    ['campo a mais (h)', { ...copy(0), h: 0.3 }, 'h should not exist'],
    ['sem w', { index: 0, x: 0.1, y: 0.1 }, 'placed.0.w'],
    ['sem index', { x: 0.1, y: 0.1, w: 0.3 }, 'placed.0.index'],
  ])('Entrada com campo a mais ou a menos: %s é 400', async (_label, entry, expected) => {
    expectRefusedAt(await imageCopiesErrors(withPlaced([entry])), expected);
  });

  it('Entrada com campo a mais ou a menos: placed sem count é 400 em count, e as posições não entram no adjust', async () => {
    expectRefusedAt(await imageCopiesErrors({ placed: [copy(0)] }), 'imageCopies.count');

    const document = clone(composeDescriptorFixture());
    const [card] = composeBlock(document, 'offers').cards;
    Reflect.set(card, 'adjust', { photo: { copies: [copy(0)] } });
    const body = { document };
    const messages = await pipeErrors(ValidateSpotComposeDto, body);
    expectRefusedAt(messages, 'adjust.photo.property copies should not exist');
  });

  it('Contagem menor que o índice: count 2 com index 2 é 400 na entrada 0', async () => {
    expectRefusedAtEntry(await imageCopiesErrors(withPlaced([copy(2)], 2)), 0, 'index');
    expect(await imageCopiesErrors(withPlaced([copy(1)], 2))).toEqual([]);
  });

  it.each([
    ['uma entrada que é número', [3]],
    ['uma entrada que é texto', ['x']],
    ['uma entrada nula', [null]],
    ['placed que é objeto', copy(0)],
    ['placed que é texto', 'abc'],
  ])('Objeto incompleto ou com campo a mais: %s é 400', async (_label, placed) => {
    expect(await imageCopiesErrors(withPlaced(placed))).not.toEqual([]);
  });
});
