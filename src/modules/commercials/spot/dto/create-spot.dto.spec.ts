import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSpotDto } from './create-spot.dto';

const UUID = '11111111-1111-4111-8111-111111111111';
const ok = { title: 'x', artAssetId: UUID, kitId: UUID, offers: [{ productId: UUID }] };
const errors = async (body: object) =>
  (await validate(plainToInstance(CreateSpotDto, body))).map((e) => e.property);

describe('CreateSpotDto (forma, 400)', () => {
  it('corpo mínimo é válido', async () => expect(await errors(ok)).toEqual([]));
  it('tier luxo, preset dança, sem arte e título vazio são 400', async () => {
    expect(await errors({ ...ok, tier: 'luxo' })).toContain('tier');
    expect(await errors({ ...ok, preset: 'dança' })).toContain('preset');
    expect(await errors({ ...ok, artAssetId: undefined })).toContain('artAssetId');
    expect(await errors({ ...ok, title: '' })).toContain('title');
    expect(await errors({ ...ok, offers: [{ productId: 'x' }] })).toContain('offers');
  });
  it('região fora de 0..1 e texto livre acima de 140 caracteres', async () => {
    expect(await errors({ ...ok, region: { x: 2, y: 0, w: 0.4, h: 0.3 } })).toContain('region');
    expect(await errors({ ...ok, opening: 'a'.repeat(141) })).toContain('opening');
  });
});
