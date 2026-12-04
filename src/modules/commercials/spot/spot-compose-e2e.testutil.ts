import { randomUUID } from 'crypto';
import type { useE2eHarness } from '../../../shared/testing/e2e-harness';
import type { SpotComposeSeed } from '../../../shared/testing/spot-compose-seed.testutil';
import type { SpotComposeDescriptor } from './domain/spot-compose-descriptor';
import { composeBlock, composeDescriptorFixture } from './domain/spot-compose-descriptor.testutil';

export const SPOT_COMPOSE_BASE = '/v1/commercials/spots/compose';

/** O descritor de teste apontando para a semente: as seis primeiras fotos, o cliente com logo e o kit aprovado. */
export function seededDescriptor(spot: SpotComposeSeed, firstPhoto = 0): SpotComposeDescriptor {
  const document = composeDescriptorFixture();
  composeBlock(document, 'offers').cards.forEach((card, index) => {
    card.galleryImageId = spot.photos[(firstPhoto + index) % spot.photos.length].id;
  });
  document.clientId = spot.clients[0].id;
  const character = composeBlock(document, 'character');
  character.kitId = spot.kits[0].kitId;
  character.bibleVersion = 1;
  return document;
}

/** As chamadas autenticadas do e2e das rotas do "Compor a peça" (o `token` é o do usuário da semente). */
export function composeApi(
  h: Pick<ReturnType<typeof useE2eHarness>, 'http'>,
  tokenOf: () => string,
  spotOf: () => SpotComposeSeed,
) {
  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) =>
    h
      .http()
      [method](`${SPOT_COMPOSE_BASE}${path}`)
      .set('Authorization', `Bearer ${tokenOf()}`)
      .send(body);
  const created = async (over: Record<string, unknown> = {}) =>
    (
      await call('post', '/drafts', {
        creationKey: randomUUID(),
        document: seededDescriptor(spotOf()),
        ...over,
      })
    ).body.data;
  const save = (draft: { id: string; revision: number }, over: Record<string, unknown> = {}) =>
    call('put', `/drafts/${draft.id}`, {
      mutationId: randomUUID(),
      expectedRevision: draft.revision,
      title: 'Ofertas da semana 49',
      tier: 'economico',
      preset: 'apresenta',
      document: seededDescriptor(spotOf()),
      ...over,
    });
  return { call, created, save };
}
