import type {
  SpotComposeDescriptor,
  SpotComposeImageCopies,
  SpotComposePlacedCopy,
} from './spot-compose-descriptor';
import { composeBlock } from './spot-compose-descriptor.testutil';

/** Uma cópia solta, na ordem das chaves do contrato (`index`, `x`, `y`, `w`). */
export const placedCopy = (
  index: number,
  x: number,
  y: number,
  w: number,
): SpotComposePlacedCopy => ({
  index,
  x,
  y,
  w,
});

/** Põe `imageCopies` no card da posição dada do bloco de ofertas do descritor de teste e devolve o mesmo descritor. */
export function withImageCopies(
  descriptor: SpotComposeDescriptor,
  position: number,
  imageCopies: SpotComposeImageCopies,
): SpotComposeDescriptor {
  composeBlock(descriptor, 'offers').cards[position].imageCopies = imageCopies;
  return descriptor;
}
