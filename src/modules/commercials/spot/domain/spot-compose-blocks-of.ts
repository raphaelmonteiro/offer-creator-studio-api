import type {
  SpotComposeBlock,
  SpotComposeBlockType,
  SpotComposeDescriptor,
} from './spot-compose-descriptor';

/** Os blocos de um tipo, na ordem do descritor (o fundo e o personagem vêm em lista de um, ou vazia). */
export function composeBlocksOf<T extends SpotComposeBlockType>(
  descriptor: SpotComposeDescriptor,
  type: T,
): Array<Extract<SpotComposeBlock, { type: T }>> {
  return descriptor.blocks.filter(
    (block): block is Extract<SpotComposeBlock, { type: T }> => block.type === type,
  );
}
