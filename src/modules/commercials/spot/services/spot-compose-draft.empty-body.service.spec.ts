import type {
  CreateSpotComposeDraftDto,
  SaveSpotComposeDraftDto,
  ValidateSpotComposeDto,
} from '../dto/spot-compose-draft.dto';
import { worldWithDraft } from './spot-compose-draft-save.testutil';
import { httpFailure, USER } from './spot-compose-draft.testutil';

const MISSING = { status: 400, body: { code: 'SPOT_COMPOSE_DOCUMENT_INVALID' } };
const NO_DOCUMENT = {
  ...MISSING,
  body: { ...MISSING.body, details: { path: 'document' } },
};

// O pipe global devolve o corpo `{}` sem validar (smart-validation.pipe.ts), então o serviço recebe o DTO sem campos.
describe('rascunho do "Compor a peça": corpo sem document (DT-284)', () => {
  it.each([
    ['ausente', {}],
    ['null', { document: null }],
  ])('PUT com document %s é 400 no document, sem gravar', async (_label, body) => {
    const { saver, row, id, config } = await worldWithDraft(3);
    const before = JSON.stringify(row);

    const failure = await httpFailure(
      saver.save(USER, id, body as SaveSpotComposeDraftDto, config),
    );

    expect(failure).toMatchObject(NO_DOCUMENT);
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each([
    ['ausente', {}],
    ['null', { document: null }],
  ])('POST /validate com document %s é 400 no document', async (_label, body) => {
    const { service, config } = await worldWithDraft();

    const failure = await httpFailure(
      service.validate(USER, body as ValidateSpotComposeDto, config),
    );

    expect(failure).toMatchObject(NO_DOCUMENT);
  });

  it('POST de criar sem a creationKey é o 400 do pipe na chave, e não devolve nem grava rascunho', async () => {
    const { service, drafts, config } = await worldWithDraft();
    const count = drafts.length;

    const failure = await httpFailure(
      service.create(USER, {} as CreateSpotComposeDraftDto, config),
    );

    // o `code` BAD_REQUEST é do filtro global (e2e); o serviço lança a mesma exceção que o pipe
    expect(failure).toEqual({
      status: 400,
      body: expect.objectContaining({ message: ['creationKey must be a UUID'] }),
    });
    expect(failure.body).not.toHaveProperty('code');
    expect(drafts).toHaveLength(count);
  });
});
