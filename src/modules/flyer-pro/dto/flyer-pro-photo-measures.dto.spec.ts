import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GLOBAL_VALIDATION_OPTIONS } from '../../../common/config/http-app.config';
import { PhotoMeasuresDto } from './flyer-pro-photo-measures.dto';

const ID = '913aa666-718c-4521-9cd8-e99be02cd904';
const ids = (count: number) => Array.from({ length: count }, () => ID);

/** As restrições violadas por campo, com as opções do pipe global. */
async function problemsOf(body: object): Promise<string[]> {
  const errors = await validate(plainToInstance(PhotoMeasuresDto, body), GLOBAL_VALIDATION_OPTIONS);
  return errors.flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((rule) => `${error.property}.${rule}`),
  );
}

describe('PhotoMeasuresDto', () => {
  it.each([1, 50])('aceita %i ids', async (count) => {
    expect(await problemsOf({ galleryImageIds: ids(count) })).toEqual([]);
  });

  it.each([
    ['lista vazia', { galleryImageIds: [] }, ['galleryImageIds.arrayMinSize']],
    ['51 ids', { galleryImageIds: ids(51) }, ['galleryImageIds.arrayMaxSize']],
    ['id que não é UUID', { galleryImageIds: [ID, 'lata'] }, ['galleryImageIds.isUuid']],
    ['null entre os ids', { galleryImageIds: [null] }, ['galleryImageIds.isUuid']],
    ['campo a mais', { galleryImageIds: [ID], force: 1 }, ['force.whitelistValidation']],
  ])('recusa %s', async (_name, body, expected) => {
    expect(await problemsOf(body)).toEqual(expected);
  });

  it.each([
    ['null', { galleryImageIds: null }],
    ['texto', { galleryImageIds: ID }],
  ])('recusa %s no lugar da lista', async (_name, body) => {
    expect(await problemsOf(body)).toContain('galleryImageIds.isArray');
  });
});
