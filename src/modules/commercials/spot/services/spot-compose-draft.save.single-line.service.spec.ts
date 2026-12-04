import { randomUUID } from 'crypto';
import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { saveBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { httpFailure, USER } from './spot-compose-draft.testutil';

const header = (d: SpotComposeDescriptor) => composeBlock(d, 'header');
const footer = (d: SpotComposeDescriptor) => composeBlock(d, 'footer');

describe('SpotComposeDraftSaveService.save: textos de uma linha só (59)', () => {
  it('slogan com quebra de linha é 400 no texto do slogan, sem gravar, e o reenvio do mesmo corpo repete o 400', async () => {
    const { saver, row, id, config } = await worldWithDraft();
    const before = JSON.stringify(row);
    const mutationId = randomUUID();
    const body = () =>
      saveBody({ mutationId }, (d) =>
        Object.assign(header(d).elements[1], { text: 'Ofertas que\ncabem no bolso' }),
      );

    for (const attempt of [1, 2]) {
      const failure = await httpFailure(saver.save(USER, id, body(), config));

      expect({ attempt, ...(failure as object) }).toMatchObject({
        attempt,
        status: 400,
        body: {
          code: 'SPOT_COMPOSE_DOCUMENT_INVALID',
          message: 'O texto não pode ter quebra de linha.',
          details: { path: 'blocks[1].elements[1].text' },
        },
      });
      expect(JSON.stringify(row)).toBe(before);
    }
  });

  it('o endereço com o ponto do meio grava como veio', async () => {
    const { saver, row, id, config } = await worldWithDraft();

    await saver.save(
      USER,
      id,
      saveBody({}, (d) =>
        Object.assign(footer(d).elements[0], { text: 'Rua das Flores, 120 · Centro' }),
      ),
      config,
    );

    expect(footer(row.document).elements[0]).toMatchObject({
      text: 'Rua das Flores, 120 · Centro',
    });
  });
});
