import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateClientDto } from './create-client.dto';
import { UpdateClientDto } from './update-client.dto';

describe('headers nos DTOs de cliente', () => {
  it('rejeita headers que não é lista (UpdateClientDto)', async () => {
    const errors = await validate(plainToInstance(UpdateClientDto, { headers: 'abc' }));
    expect(errors.map((e) => e.property)).toContain('headers');
  });

  it('rejeita item de headers que não é objeto (CreateClientDto)', async () => {
    const errors = await validate(
      plainToInstance(CreateClientDto, { name: 'E', cnpj: '12', headers: ['x', 1] }),
    );
    expect(errors.map((e) => e.property)).toContain('headers');
  });

  it('aceita headers null e lista vazia', async () => {
    for (const headers of [null, []]) {
      const errors = await validate(
        plainToInstance(CreateClientDto, { name: 'E', cnpj: '12', headers }),
      );
      expect(errors.filter((e) => e.property === 'headers')).toHaveLength(0);
    }
  });
});

describe('cards nos DTOs de cliente', () => {
  const invalidOn = async (dto: new () => object, body: object) =>
    (await validate(plainToInstance(dto, body))).map((e) => e.property);

  it('rejeita cards que não é lista, texto ou objeto (UpdateClientDto)', async () => {
    for (const cards of ['abc', { id: 'x' }, 7]) {
      expect(await invalidOn(UpdateClientDto, { cards })).toContain('cards');
    }
  });

  it('rejeita item de cards que não é objeto, nulo inclusive (CreateClientDto)', async () => {
    for (const cards of [['x', 1], [{ id: 'c1' }, null], [[]]]) {
      expect(await invalidOn(CreateClientDto, { name: 'E', cnpj: '12', cards })).toContain('cards');
    }
  });

  it('aceita cards null, lista vazia e objetos com conteúdo qualquer', async () => {
    for (const cards of [null, [], [{ id: 'c1', name: 'A', theme: { novo: 1 }, fonts: {} }]]) {
      expect(await invalidOn(CreateClientDto, { name: 'E', cnpj: '12', cards })).not.toContain(
        'cards',
      );
    }
  });

  it('aceita o PATCH sem cards', async () => {
    expect(await invalidOn(UpdateClientDto, { name: 'Só o nome' })).not.toContain('cards');
  });
});
