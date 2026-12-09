import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { SpotComposeImageCopiesDto } from './spot-compose-image-copies.dto';
import {
  bodyWithImageCopies as bodyWith,
  expectRefusedAt,
  imageCopiesErrors as errorsWith,
} from './spot-compose-image-copies.dto.testutil';
import { SpotComposeOffersBlockDto } from './spot-compose-offers-block.dto';
import { ValidateSpotComposeDto } from './spot-compose-draft.dto';
import { pipeErrors, throughPipe } from './spot-compose-dto.testutil';

describe('SpotComposeImageCopiesDto: o campo imageCopies do card (400)', () => {
  it('aceita duas cópias lado a lado e três empilhadas, e o card as guarda como instância do DTO', async () => {
    expect(await errorsWith({ count: 2 })).toEqual([]);
    expect(await errorsWith({ count: 3, stacked: true })).toEqual([]);

    const result = await throughPipe<ValidateSpotComposeDto>(
      ValidateSpotComposeDto,
      bodyWith({ count: 3, stacked: true }),
    );
    const offers = result.ok && (result.value.document.blocks[2] as SpotComposeOffersBlockDto);
    expect(offers && offers.cards[0].imageCopies).toBeInstanceOf(SpotComposeImageCopiesDto);
    expect(offers && offers.cards[0].imageCopies).toEqual({ count: 3, stacked: true });
  });

  it('Seis cópias lado a lado: aceita count 4, count 5 empilhado e count 6, e nenhuma delas é recusada', async () => {
    expect(await errorsWith({ count: 4 })).toEqual([]);
    expect(await errorsWith({ count: 5, stacked: true })).toEqual([]);
    expect(await errorsWith({ count: 6 })).toEqual([]);
  });

  it('o card sem o campo passa, e o descritor de teste não o traz', async () => {
    expect(await errorsWith(undefined)).toEqual([]);
    expect(JSON.stringify(composeDescriptorFixture())).not.toContain('imageCopies');
  });

  it.each([
    ['1 (a uma cópia o card fica sem o campo)', 1],
    ['0', 0],
    ['7', 7],
    ['2.5', 2.5],
    ['"2" em texto', '2'],
    ['null', null],
  ])('Contagem fora de 2 e 6: count %s é 400 com o caminho do campo', async (_label, count) => {
    expectRefusedAt(await errorsWith({ count }), 'imageCopies.count');
  });

  it.each([
    ['false', false],
    ['"true" em texto', 'true'],
    ['1', 1],
    ['null', null],
  ])('Modo que não é verdadeiro: stacked %s é 400 com o caminho do campo', async (_l, stacked) => {
    expectRefusedAt(await errorsWith({ count: 2, stacked }), 'imageCopies.stacked');
  });

  it.each([
    ['objeto vazio', {}],
    ['só o modo', { stacked: true }],
    ['campo a mais', { count: 2, gap: 4 }],
  ])('Objeto incompleto ou com campo a mais: %s é 400', async (_label, imageCopies) => {
    expectRefusedAt(await errorsWith(imageCopies), 'imageCopies');
  });

  it('o campo desconhecido dentro do objeto é recusado pelo pipe global pelo nome dele', async () => {
    expectRefusedAt(await errorsWith({ count: 2, gap: 4 }), 'gap should not exist');
  });

  it.each([
    ['texto', 'duas'],
    ['número', 2],
    ['lista', [2]],
  ])('imageCopies que não é objeto (%s) é 400', async (_label, imageCopies) => {
    expect(await errorsWith(imageCopies)).not.toEqual([]);
  });

  it('Campo nulo no card: imageCopies null é 400 na primeira gravação e no reenvio do mesmo corpo', async () => {
    const body = bodyWith(null);
    const first = await pipeErrors(ValidateSpotComposeDto, body);
    const again = await pipeErrors(ValidateSpotComposeDto, body);

    expectRefusedAt(first, 'imageCopies');
    expect(again).toEqual(first);
  });
});
