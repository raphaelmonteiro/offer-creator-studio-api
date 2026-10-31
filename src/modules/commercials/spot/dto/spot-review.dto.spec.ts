import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SpotChooseDto, SpotVetoesDto } from './spot-review.dto';

const errors = async (cls: new () => object, body: object) =>
  (await validate(plainToInstance(cls, body))).length;

describe('DTOs do gate humano', () => {
  it('vetos: os três tipos e `[]` passam; tipo desconhecido, repetido ou não lista dá 400', async () => {
    expect(await errors(SpotVetoesDto, { vetoes: [] })).toBe(0);
    expect(
      await errors(SpotVetoesDto, {
        vetoes: ['invented_text', 'wrong_spoken_price', 'invented_face'],
      }),
    ).toBe(0);
    expect(await errors(SpotVetoesDto, { vetoes: ['feio'] })).toBeGreaterThan(0);
    expect(
      await errors(SpotVetoesDto, { vetoes: ['invented_text', 'invented_text'] }),
    ).toBeGreaterThan(0);
    expect(await errors(SpotVetoesDto, { vetoes: 'invented_text' })).toBeGreaterThan(0);
  });

  it('choose exige candidateId uuid e expectedRevision inteiro positivo', async () => {
    const ok = { candidateId: '11111111-1111-4111-8111-111111111111', expectedRevision: 2 };
    expect(await errors(SpotChooseDto, ok)).toBe(0);
    expect(await errors(SpotChooseDto, { ...ok, candidateId: 'x' })).toBeGreaterThan(0);
    expect(await errors(SpotChooseDto, { ...ok, expectedRevision: 0 })).toBeGreaterThan(0);
  });
});
