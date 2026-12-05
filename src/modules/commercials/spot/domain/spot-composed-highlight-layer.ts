import type { SpotCanvasHighlight } from '../../spot-canvas/spot-canvas.props';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * A camada do destaque de uma oferta falada no spot composto (change 62, D-24, C-14): o card cujo bloco de ofertas tem `z`
 * ABAIXO do personagem sobe atrás dele (`under_clip`, antes do clipe), para o personagem não perder o pedaço que cai dentro
 * da caixa do card; todo o resto sobe por cima (`over_clip`). `z` igual não é "abaixo". Sem personagem no descritor, ou com
 * um destaque que não é de card (o logo do fechamento), vale `over_clip`.
 */
export function composedHighlightLayer(
  descriptor: SpotComposeDescriptor,
  offerBeatId: string | null,
): NonNullable<SpotCanvasHighlight['layer']> {
  const [character] = composeBlocksOf(descriptor, 'character');
  const owner = composeBlocksOf(descriptor, 'offers').find((block) =>
    block.cards.some((card) => card.id === offerBeatId),
  );
  return character && owner && owner.z < character.z ? 'under_clip' : 'over_clip';
}
