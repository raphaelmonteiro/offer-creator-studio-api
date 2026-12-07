import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * A peça com os ids dos fundos gerados trocados pelos de `ids` (a cópia do rascunho). Da lista `generatedIds` sai o que
 * não tem par; o fundo em uso sem par fica como está, e a leitura o avisa como fundo que sumiu. Não altera a original.
 */
export function withBackgroundIds(
  document: SpotComposeDescriptor,
  ids: ReadonlyMap<string, string>,
): SpotComposeDescriptor {
  const copy = structuredClone(document);
  for (const background of composeBlocksOf(copy, 'background')) {
    background.ai.generatedIds = background.ai.generatedIds.flatMap((id) => ids.get(id) ?? []);
    if (background.fill.kind === 'ai')
      background.fill.imageId = ids.get(background.fill.imageId) ?? background.fill.imageId;
  }
  return copy;
}
