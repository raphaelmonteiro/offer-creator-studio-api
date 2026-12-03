import { randomUUID } from 'crypto';
import { COMPOSE_IDS } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';

/** A referência que a checagem de teste diz faltar: 404 `TEST_REF_NOT_FOUND`, apontando o primeiro card. */
export const TEST_MISSING_REF: SpotComposeMissingRef = {
  kind: 'gallery_image',
  id: randomUUID(),
  blockId: COMPOSE_IDS.offers,
  elementId: COMPOSE_IDS.card(1),
  notFound: { code: 'TEST_REF_NOT_FOUND', message: 'referência de teste' },
};

/** A checagem de referência de teste (para `composeWorld({ checks })`): sempre devolve `TEST_MISSING_REF`. */
export const TEST_REF_CHECK: SpotComposeReferenceCheck = { check: async () => [TEST_MISSING_REF] };
