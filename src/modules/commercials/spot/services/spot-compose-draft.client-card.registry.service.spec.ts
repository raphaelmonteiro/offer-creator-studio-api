import { ClientsService } from '../../../clients/clients.service';
import { clientCardCopy, withClientCard } from '../domain/spot-compose-client-card.testutil';
import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { COMPOSE_IDS, composeBlock, composeId } from '../domain/spot-compose-descriptor.testutil';
import { SpotComposeDraftDuplicateService } from './spot-compose-draft-duplicate.service';
import { SpotComposeDraftSaveService } from './spot-compose-draft-save.service';
import { saveBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { SpotComposeDraftService } from './spot-compose-draft.service';
import { USER } from './spot-compose-draft.testutil';
import { SpotComposeVideoService } from './spot-compose-video.service';

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const withCopy = (d: SpotComposeDescriptor) => void withClientCard(d);

describe('o servidor não lê o cadastro do card (change 64)', () => {
  it('card excluído do cadastro: o rascunho lê e salva de novo, 200, com a cópia igual', async () => {
    const { saver, service, world, id, config } = await withWorld();
    await saver.save(USER, id, saveBody({}, withCopy), config);
    world.clients.set(COMPOSE_IDS.client, {
      id: COMPOSE_IDS.client,
      logoUrl: 'http://cdn/logo.png',
      cards: [],
    } as never);

    const read = await service.get(USER, id, config);
    const again = await saver.save(
      USER,
      id,
      saveBody({ expectedRevision: read.draft.revision }, (d) => {
        Object.assign(d, read.draft.document);
      }),
      config,
    );

    expect(offers(again.draft.document).style.clientCard).toStrictEqual(clientCardCopy());
  });

  it('cliente da peça diferente do da cópia: grava 200, a verificação é da tela', async () => {
    const { saver, world, id, config } = await withWorld();
    const other = composeId(777);
    world.clients.set(other, { id: other, logoUrl: 'http://cdn/outro-logo.png' });

    const saved = await saver.save(
      USER,
      id,
      saveBody({}, (d) => {
        d.clientId = other;
        withClientCard(d, clientCardCopy({ id: 'card-do-piccin' }));
      }),
      config,
    );

    expect(saved.draft.document.clientId).toBe(other);
    expect(offers(saved.draft.document).style.clientCard?.id).toBe('card-do-piccin');
  });

  it('com ou sem a cópia o servidor consulta o cliente o mesmo número de vezes', async () => {
    const plain = await withWorld();
    await plain.saver.save(USER, plain.id, saveBody(), plain.config);
    const carded = await withWorld();
    await carded.saver.save(USER, carded.id, saveBody({}, withCopy), carded.config);

    expect(carded.world.queries.client).toBe(plain.world.queries.client);
  });

  it.each([
    ['SpotComposeDraftService', SpotComposeDraftService],
    ['SpotComposeDraftSaveService', SpotComposeDraftSaveService],
    ['SpotComposeDraftDuplicateService', SpotComposeDraftDuplicateService],
    ['SpotComposeVideoService', SpotComposeVideoService],
  ])('%s não injeta o ClientsService', (_name, service) => {
    const injected: unknown[] = Reflect.getMetadata('design:paramtypes', service) ?? [];

    expect(injected.length).toBeGreaterThan(0);
    expect(injected).not.toContain(ClientsService);
  });
});

async function withWorld() {
  const world = await worldWithDraft();
  return { ...world, world };
}
