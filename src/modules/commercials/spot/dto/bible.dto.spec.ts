import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MasterViewDto, PatchBibleDto } from './bible.dto';

const errors = async (cls: new () => object, body: object) =>
  (await validate(plainToInstance(cls, body))).map((e) => e.property);

describe('DTOs da Bíblia (forma, 400)', () => {
  it('PATCH exige expectedRevision inteiro ≥ 1', async () => {
    expect(await errors(PatchBibleDto, {})).toContain('expectedRevision');
    expect(await errors(PatchBibleDto, { expectedRevision: 0 })).toContain('expectedRevision');
    expect(await errors(PatchBibleDto, { expectedRevision: 1 })).toEqual([]);
  });
  it('ficha, léxico e ajustes com forma errada', async () => {
    expect(
      await errors(PatchBibleDto, { expectedRevision: 1, sheet: { wardrobe: [{ en: 5 }] } }),
    ).toContain('sheet');
    expect(await errors(PatchBibleDto, { expectedRevision: 1, lexicon: [{ term: 1 }] })).toContain(
      'lexicon',
    );
    expect(await errors(MasterViewDto, { adjustments: 'a'.repeat(501) })).toContain('adjustments');
  });
});
