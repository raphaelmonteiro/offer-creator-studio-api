import { BadRequestException } from '@nestjs/common';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { clone } from './spot-compose-dto.testutil';
import { SpotComposeDescriptorDto } from './spot-compose-descriptor.dto';
import { validateComposeDescriptorBody } from './validate-compose-descriptor-body';

const messagesOf = async (body: object): Promise<string[]> => {
  try {
    await validateComposeDescriptorBody(body);
  } catch (err) {
    expect(err).toBeInstanceOf(BadRequestException);
    return ([] as string[]).concat((err as BadRequestException).getResponse()['message']);
  }
  throw new Error('o descritor devia ser recusado');
};

describe('validateComposeDescriptorBody: o descritor do multipart pelas regras do pipe global', () => {
  it('o descritor de teste passa e vira instância do DTO, com os blocos nas classes do tipo', async () => {
    const result = await validateComposeDescriptorBody(clone(composeDescriptorFixture()));

    expect(result).toBeInstanceOf(SpotComposeDescriptorDto);
    expect(result.blocks).toHaveLength(5);
    expect(result.blocks[2].constructor.name).toBe('SpotComposeOffersBlockDto');
  });

  it.each(['blocks', 'speech', 'format', 'schemaVersion'])(
    'sem %s: 400 com a lista de mensagens, e não um erro de execução',
    async (field) => {
      const body = clone(composeDescriptorFixture()) as unknown as Record<string, unknown>;
      delete body[field];

      expect((await messagesOf(body)).length).toBeGreaterThan(0);
    },
  );

  it('campo fora do formato: 400 (forbidNonWhitelisted)', async () => {
    const body = { ...clone(composeDescriptorFixture()), extra: 1 };

    expect(await messagesOf(body)).toEqual(['property extra should not exist']);
  });

  it('bloco com tipo desconhecido e card com preço de tipo errado: 400', async () => {
    const unknown = clone(composeDescriptorFixture());
    (unknown.blocks[0] as unknown as { type: string }).type = 'video';
    const wrongPrice = clone(composeDescriptorFixture());
    (wrongPrice.blocks[2] as unknown as { cards: Array<{ price: unknown }> }).cards[0].price = 3.99;

    expect((await messagesOf(unknown)).length).toBeGreaterThan(0);
    expect((await messagesOf(wrongPrice)).length).toBeGreaterThan(0);
  });

  it('o descritor do multipart aceita imageCopies com count 3 e recusa count 7 com o caminho do card', async () => {
    const withCopies = (imageCopies: unknown): object => {
      const descriptor = clone(composeDescriptorFixture());
      Reflect.set(composeBlock(descriptor, 'offers').cards[0], 'imageCopies', imageCopies);
      return descriptor;
    };

    await expect(validateComposeDescriptorBody(withCopies({ count: 3 }))).resolves.toBeInstanceOf(
      SpotComposeDescriptorDto,
    );
    const refused = await messagesOf(withCopies({ count: 7 }));
    expect(refused.every((m) => m.startsWith('blocks.2.cards.0.imageCopies.count'))).toBe(true);
  });

  it('Cópias soltas em todas as portas: o descritor do multipart aceita uma cópia solta e recusa w 0,05 com o caminho de placed.0.w', async () => {
    const withPlaced = (w: number): object => {
      const descriptor = clone(composeDescriptorFixture());
      Reflect.set(composeBlock(descriptor, 'offers').cards[0], 'imageCopies', {
        count: 3,
        placed: [{ index: 1, x: 0.55, y: 0.6, w }],
      });
      return descriptor;
    };

    await expect(validateComposeDescriptorBody(withPlaced(0.35))).resolves.toBeInstanceOf(
      SpotComposeDescriptorDto,
    );
    const refused = await messagesOf(withPlaced(0.05));
    expect(refused.every((m) => m.startsWith('blocks.2.cards.0.imageCopies.placed.0.w'))).toBe(
      true,
    );
  });
});
