import { characterCoversOf } from './spot-character-coverage';
import { centered, maskOfSpans } from './spot-character-mask.testutil';
import {
  characterContext,
  descriptorWithCharacter,
  readyCutout,
} from './spot-character-rules.testutil';
import type { AlphaMask } from './spot-character-mask';
import type {
  SpotComposeDescriptor,
  SpotComposeFraming,
  SpotComposeRect,
} from './spot-compose-descriptor';
import { composeBlock } from './spot-compose-descriptor.testutil';

export type Mutation = (descriptor: SpotComposeDescriptor) => void;

export const rect = (x: number, y: number, w: number, h: number): SpotComposeRect => ({
  x,
  y,
  w,
  h,
});
/** Figura toda opaca: a silhueta é o próprio retângulo do personagem. */
export const SQUARE: AlphaMask = maskOfSpans(100, centered(100, 100, 100));
/** Metade de cima só no meio (colunas 40 a 60), metade de baixo inteira: "um braço" que o corte do busto deixa de fora. */
export const ARMS_LOW: AlphaMask = maskOfSpans(100, [
  ...centered(100, 20, 50),
  ...centered(100, 100, 50),
]);

/**
 * O descritor de teste com o personagem no retângulo pedido, o topo e o rodapé escondidos e os seis cards parados no
 * canto de cima à direita: cada teste põe só o que quer cobrir (as posições dos cards da fixture não entram na conta).
 */
export function scene(
  character: SpotComposeRect,
  mutate: Mutation = () => undefined,
  framing: SpotComposeFraming = 'full',
  ratio: number | null = null,
): SpotComposeDescriptor {
  const descriptor = descriptorWithCharacter(framing, character, ratio);
  composeBlock(descriptor, 'header').visible = false;
  composeBlock(descriptor, 'footer').visible = false;
  composeBlock(descriptor, 'offers').cards.forEach(
    (card) => (card.rect = rect(0.9, 0, 0.05, 0.05)),
  );
  mutate(descriptor);
  return descriptor;
}

export const card = (d: SpotComposeDescriptor, position: number) =>
  composeBlock(d, 'offers').cards[position - 1];
export const logo = (d: SpotComposeDescriptor) => composeBlock(d, 'header').elements[0];
export const address = (d: SpotComposeDescriptor) => composeBlock(d, 'footer').elements[0];

/** Os elementos cobertos como `[tipo, id]`, na ordem da resposta. */
export const coveredOf = (
  descriptor: SpotComposeDescriptor,
  mask: AlphaMask = SQUARE,
): Array<[string, string]> =>
  characterCoversOf(descriptor, characterContext(readyCutout(mask))).map((cover) => [
    cover.kind,
    cover.elementId,
  ]);

/** Mostra o rodapé só com o endereço, no retângulo pedido (os outros elementos do rodapé escondidos). */
export const footerAddressAt =
  (where: SpotComposeRect): Mutation =>
  (descriptor) => {
    composeBlock(descriptor, 'footer').visible = true;
    composeBlock(descriptor, 'footer').elements.forEach((element) => (element.visible = false));
    address(descriptor).visible = true;
    address(descriptor).rect = where;
  };
