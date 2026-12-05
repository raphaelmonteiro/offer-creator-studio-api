import type { SpotComposeBlock, SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * Os blocos que o personagem não cobre (D-13; pura): visíveis, com `z` maior que o do personagem. São eles que a
 * captura põe no plano da frente; sem bloco de personagem não há ordem a respeitar e a lista é vazia. O fundo tem o
 * menor `z` do descritor e nunca entra.
 */
export function composeBlocksAboveCharacter(descriptor: SpotComposeDescriptor): SpotComposeBlock[] {
  const character = descriptor.blocks.find((block) => block.type === 'character');
  if (!character) return [];
  return descriptor.blocks.filter(
    (block) => block.type !== 'character' && block.visible && block.z > character.z,
  );
}
