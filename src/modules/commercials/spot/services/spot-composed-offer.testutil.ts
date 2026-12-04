import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composedUploadMeta } from '../domain/spot-composed-upload-meta.testutil';
import type { SpotComposedUploadMeta } from '../domain/spot-composed-upload-meta';
import { SPOT_COMPOSED_UPLOAD_META_KEY } from '../domain/spot-composed-upload-meta';
import { matchesWhere } from './typeorm-where.testutil';

export const OFFER_UPLOAD_ID = '00000000-0000-4000-8000-0000000000b1';
export const OFFER_SPOT_ID = 's1';
export const OFFER_USER_ID = 'u1';

const cardsOf = (descriptor: SpotComposeDescriptor) => composeBlock(descriptor, 'offers').cards;

/** Os ids dos cards do descritor de teste: o macarrão (falado, 2º), o frango (falado, 3º) e o café (só na tela, 6º). */
export const OFFER_CARDS = {
  macaroni: cardsOf(composeDescriptorFixture())[1].id,
  chicken: cardsOf(composeDescriptorFixture())[2].id,
  coffee: cardsOf(composeDescriptorFixture())[5].id,
};

/** O descritor de teste com a mudança que o teste quer (a que a tela mandaria como descritor novo). */
export function descriptorWith(
  change: (cards: ReturnType<typeof cardsOf>) => void,
): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  change(cardsOf(descriptor));
  return descriptor;
}

/** O preço trocado do card falado (macarrão) e do card só na tela (café). */
export const macaroniAt = (price: string) => descriptorWith((cards) => (cards[1].price = price));
export const coffeeAt = (price: string) => descriptorWith((cards) => (cards[5].price = price));

/** A linha `video_art` do plano de trás que a rota da arte recapturada gravaria (com o dono e o spot do teste). */
export function uploadRow(
  descriptor: SpotComposeDescriptor,
  over: { meta?: Partial<SpotComposedUploadMeta>; userId?: string } = {},
): Record<string, unknown> {
  return {
    id: OFFER_UPLOAD_ID,
    userId: over.userId ?? OFFER_USER_ID,
    kind: 'video_art',
    metadata: {
      [SPOT_COMPOSED_UPLOAD_META_KEY]: composedUploadMeta(descriptor, {
        spotId: OFFER_SPOT_ID,
        ...over.meta,
      }),
    },
  };
}

/** O repositório de `animation_assets` em memória: `findOneBy` com o `where` simples (id, dono e tipo da linha). */
export function assetRepository(assets: Array<Record<string, unknown>>) {
  return {
    findOneBy: jest.fn(
      async (where: Record<string, unknown>) =>
        assets.find((asset) => matchesWhere(asset, where)) ?? null,
    ),
  };
}
