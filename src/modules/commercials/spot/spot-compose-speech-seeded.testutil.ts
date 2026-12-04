import type { SpotComposeSeed } from '../../../shared/testing/spot-compose-seed.testutil';
import type { SpotComposeDescriptor } from './domain/spot-compose-descriptor';
import { composeBlock } from './domain/spot-compose-descriptor.testutil';
import { speechExampleDescriptor } from './domain/spot-compose-speech.testutil';
import { seededDescriptor } from './spot-compose-e2e.testutil';

/** A peça de exemplo da fala (31,3 s) com as fotos, o cliente e o kit da semente: o que `seededDescriptor` aponta, sem repetir a conta. */
export function seededSpeechExample(spot: SpotComposeSeed): SpotComposeDescriptor {
  const seeded = seededDescriptor(spot);
  const example = speechExampleDescriptor();
  const seededCards = composeBlock(seeded, 'offers').cards;
  composeBlock(example, 'offers').cards.forEach((card, index) => {
    card.galleryImageId = seededCards[index].galleryImageId;
  });
  example.clientId = seeded.clientId;
  const { kitId, bibleVersion } = composeBlock(seeded, 'character');
  Object.assign(composeBlock(example, 'character'), { kitId, bibleVersion });
  return example;
}
