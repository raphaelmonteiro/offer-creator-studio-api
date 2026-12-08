import {
  clientCardCopy,
  snapshotOfBytes,
  withClientCard,
} from '../domain/spot-compose-client-card.testutil';
import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { saveBody, validateBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { httpFailure, USER } from './spot-compose-draft.testutil';

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const withCopy =
  (copy = clientCardCopy()) =>
  (d: SpotComposeDescriptor) =>
    void withClientCard(d, copy);

describe('SpotComposeDraftSaveService.save: style.clientCard (change 64)', () => {
  it('grava a cópia do "Card Promo Amarelo" e a leitura devolve a mesma, campo a campo, sem mexer no snapshot', async () => {
    const { saver, service, row, id, config } = await worldWithDraft();
    const snapshot = {
      theme: { chaveNova: { b: 1, a: [2, 1] } },
      fonts: { 'Anton:400': { w: 1 } },
    };
    const copy = clientCardCopy({ snapshot });

    const saved = await saver.save(USER, id, saveBody({}, withCopy(copy)), config);
    const read = await service.get(USER, id, config);

    for (const document of [saved.draft.document, read.draft.document, row.document]) {
      expect(offers(document).style.clientCard).toStrictEqual(copy);
    }
    expect(Object.keys(offers(row.document).style.clientCard.snapshot.theme)).toEqual([
      'chaveNova',
    ]);
  });

  it('salvar o que a leitura devolveu grava o mesmo descritor, com a cópia', async () => {
    const { saver, service, row, id, config } = await worldWithDraft();
    await saver.save(USER, id, saveBody({}, withCopy()), config);
    const read = await service.get(USER, id, config);

    const again = await saver.save(
      USER,
      id,
      saveBody({ expectedRevision: read.draft.revision }, (d) => {
        Object.assign(d, read.draft.document);
      }),
      config,
    );

    expect(again.draft.document).toStrictEqual(read.draft.document);
    expect(row.document).toStrictEqual(read.draft.document);
  });

  it('sem a cópia o estilo é o de antes: a leitura não traz a chave clientCard', async () => {
    const { saver, id, config, row } = await worldWithDraft();

    await saver.save(USER, id, saveBody(), config);

    expect(offers(row.document).style).not.toHaveProperty('clientCard');
  });

  it('o snapshot de 65 536 bytes grava', async () => {
    const { saver, id, config, row } = await worldWithDraft();
    const copy = clientCardCopy({ snapshot: snapshotOfBytes(65_536) });

    await saver.save(USER, id, saveBody({}, withCopy(copy)), config);

    expect(offers(row.document).style.clientCard).toStrictEqual(copy);
  });

  it('um byte acima, 65 537: 400 no snapshot e o rascunho segue como estava', async () => {
    const { saver, id, config, row } = await worldWithDraft();
    const before = JSON.stringify(row);
    const copy = clientCardCopy({ snapshot: snapshotOfBytes(65_537) });

    const failure = await httpFailure(saver.save(USER, id, saveBody({}, withCopy(copy)), config));

    expect(failure).toMatchObject({
      status: 400,
      body: {
        code: 'SPOT_COMPOSE_DOCUMENT_INVALID',
        details: { path: 'blocks[2].style.clientCard.snapshot' },
      },
    });
    expect(JSON.stringify(row)).toBe(before);
  });
});

describe('SpotComposeDraftService.validate: style.clientCard (change 64)', () => {
  it('o descritor com a cópia é conferido sem erro pela cópia e sem gravar nada', async () => {
    const { service, drafts, config } = await worldWithDraft();

    const result = await service.validate(USER, validateBody(withCopy()), config);

    expect(offers(result.document).style.clientCard).toStrictEqual(clientCardCopy());
    expect(drafts).toHaveLength(1);
  });

  it('um snapshot de 70 000 bytes: 400 no snapshot', async () => {
    const { service, config } = await worldWithDraft();
    const copy = clientCardCopy({ snapshot: snapshotOfBytes(70_000) });

    const failure = await httpFailure(service.validate(USER, validateBody(withCopy(copy)), config));

    expect(failure).toMatchObject({
      status: 400,
      body: { details: { path: 'blocks[2].style.clientCard.snapshot' } },
    });
  });
});
