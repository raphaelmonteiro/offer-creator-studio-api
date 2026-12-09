import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { buildComposedSpotDocument, SpotComposedDocumentInput } from './spot-composed-document';
import type { SpotDocument } from './spot-document';

export const COMPOSED_CHARACTER: SpotDocument['character'] = {
  kitId: COMPOSE_IDS.kit,
  bibleVersion: 3,
  bibleVersionId: '00000000-0000-4000-8000-0000000000b3',
  masterViewAssetId: '00000000-0000-4000-8000-0000000000c3',
  voiceId: 'voz-fazendeiro',
  voiceDelivery: null,
  lexicon: [],
  subject: 'Fazendeiro',
  origin: 'mascot',
};
export const COMPOSED_ASSETS = {
  backAssetId: '00000000-0000-4000-8000-0000000000a1',
  foregroundAssetId: null,
  flatAssetId: '00000000-0000-4000-8000-0000000000a1',
  flatHash: 'f'.repeat(64),
};

export function composedInputOf(
  descriptor: SpotComposeDescriptor,
  over: Partial<SpotComposedDocumentInput> = {},
): SpotComposedDocumentInput {
  const cards = composeBlock(descriptor, 'offers').cards;
  return {
    draft: {
      id: '00000000-0000-4000-8000-0000000000d1',
      title: 'Ofertas da semana 49',
      tier: 'economico',
      preset: 'apresenta',
    },
    descriptor,
    descriptorHash: 'd'.repeat(64),
    character: COMPOSED_CHARACTER,
    art: COMPOSED_ASSETS,
    estimate: { usd: 1.24, durationS: 24 },
    imageUrls: new Map(cards.map((card) => [card.galleryImageId, `/uploads/g/${card.id}.jpg`])),
    ...over,
  };
}

/** O documento do spot composto do descritor de teste (ou de `descriptor`), pronto para os testes de quem lê o documento. */
export function composedSpotDocument(
  descriptor: SpotComposeDescriptor = composeDescriptorFixture(),
  over: Partial<SpotComposedDocumentInput> = {},
): SpotDocument {
  return buildComposedSpotDocument(composedInputOf(descriptor, over)).document;
}
