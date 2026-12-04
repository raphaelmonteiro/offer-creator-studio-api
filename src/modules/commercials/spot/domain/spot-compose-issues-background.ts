import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';

/**
 * O fundo gerado em uso não existe mais (parte 1, bloqueia): o id de `fill.imageId` chegou em `missingRefs` por não ser
 * geração pronta do rascunho ou por o arquivo ter sumido. Um id só de `ai.generatedIds` que falta não é pendência: a
 * lista de fundos é a fonte, e o fundo em uso é outro. Cor e degradê nunca têm pendência de fundo.
 */
export const backgroundGoneIssue: SpotComposeIssueRule = ({ document, missingRefs }) => {
  const [background] = composeBlocksOf(document, 'background');
  if (background?.fill.kind !== 'ai') return [];
  const inUse = background.fill.imageId;
  return missingRefs
    .filter((ref) => ref.kind === 'background' && ref.id === inUse)
    .map((ref) =>
      composeIssue(
        'SPOT_COMPOSE_BACKGROUND_GONE',
        'O fundo gerado em uso não existe mais. Escolha outro fundo.',
        { part: SPOT_COMPOSE_PARTS.background, blockId: ref.blockId, field: 'fill' },
      ),
    );
};
