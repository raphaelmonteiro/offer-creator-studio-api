import type * as request from 'supertest';
import type { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { composeDescriptorHash } from './domain/spot-compose-descriptor-hash';
import type { SpotComposeDescriptor } from './domain/spot-compose-descriptor';
import { SPOT_COMPOSE_BASE } from './spot-compose-e2e.testutil';

const SPOTS_BASE = '/v1/commercials/spots';

/** Um rascunho como as rotas o devolvem: o que a criação do vídeo e a arte recapturada precisam dele. */
export interface E2eDraft {
  id: string;
  revision: number;
  document: SpotComposeDescriptor;
}

/**
 * As chamadas multipart e de operação da change 62 sobre o app do e2e, todas autenticadas: criar o vídeo do rascunho, enviar a
 * arte recapturada e cotar e confirmar uma operação do spot. O `descriptorHash` é o do documento que a rota devolveu.
 */
export function spotVideoApi(
  h: Pick<ReturnType<typeof useE2eHarness>, 'http'>,
  tokenOf: () => string,
) {
  const auth = (call: request.Test) => call.set('Authorization', `Bearer ${tokenOf()}`);
  const createVideo = (draft: E2eDraft, art: Buffer, over: { revision?: number } = {}) =>
    auth(h.http().post(`${SPOT_COMPOSE_BASE}/drafts/${draft.id}/video`))
      .field('expectedRevision', String(over.revision ?? draft.revision))
      .field('descriptorHash', composeDescriptorHash(draft.document))
      .attach('art', art, 'art.png');
  const uploadArt = (spotId: string, descriptor: SpotComposeDescriptor, art: Buffer) =>
    auth(h.http().post(`${SPOTS_BASE}/${spotId}/composed-art`))
      .field('descriptor', JSON.stringify(descriptor))
      .attach('art', art, 'art.png');
  const operation = (spotId: string, step: 'quote' | 'confirm', body: object) =>
    auth(h.http().post(`${SPOTS_BASE}/${spotId}/operations/${step}`)).send(body);
  const getSpot = (spotId: string) => auth(h.http().get(`${SPOTS_BASE}/${spotId}`));
  return { createVideo, uploadArt, operation, getSpot };
}
