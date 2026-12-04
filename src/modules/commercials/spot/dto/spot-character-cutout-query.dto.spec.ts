import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SpotCharacterCutoutQueryDto } from './spot-character-cutout-query.dto';

const KIT = '00000000-0000-4000-8000-000000000002';
const errors = async (query: Record<string, unknown>) =>
  (await validate(plainToInstance(SpotCharacterCutoutQueryDto, query))).map((e) => e.property);

describe('SpotCharacterCutoutQueryDto (400)', () => {
  it('aceita um UUID e uma versão inteira a partir de 1, que chega como texto', async () => {
    expect(await errors({ kitId: KIT, bibleVersion: '3' })).toEqual([]);
    expect(
      plainToInstance(SpotCharacterCutoutQueryDto, { kitId: KIT, bibleVersion: '3' }).bibleVersion,
    ).toBe(3);
  });

  it('kitId: ausente, "null", vazio e texto que não é UUID', async () => {
    for (const kitId of [undefined, 'null', '', 'abc', KIT.slice(1)]) {
      expect(await errors({ kitId, bibleVersion: '1' })).toEqual(['kitId']);
    }
  });

  it('bibleVersion: ausente, "null", vazio, zero, negativo, decimal e texto', async () => {
    for (const bibleVersion of [undefined, 'null', '', '0', '-1', '1.5', 'abc']) {
      expect(await errors({ kitId: KIT, bibleVersion })).toEqual(['bibleVersion']);
    }
  });
});
