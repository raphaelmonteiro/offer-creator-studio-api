import { analyzeFigure } from './spot-character-figure';
import type {
  SpotCharacterCutoutReadyContext,
  SpotCharacterRuleContext,
} from './spot-character-rule-context';
import type { AlphaMask } from './spot-character-mask';
import { centered, figureWithNeck, maskOfSpans } from './spot-character-mask.testutil';
import type {
  SpotComposeDescriptor,
  SpotComposeFraming,
  SpotComposeRect,
} from './spot-compose-descriptor';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';

/** Figura de pescoço em 0,22 e 600 px de largura por 1000 de altura (busto em 0,44, meio corpo em 0,70). */
export const FARMER_MASK = figureWithNeck({ neckFrom: 201, neckRows: 40 });
/** Figura sem pescoço e da largura da altura × 0,6 em todas as linhas: o busto de 9:16 pede 19,2 %. */
export const WIDE_MASK = maskOfSpans(600, centered(600, 600, 1000));

/** O recorte que deu certo, como o carregador o entrega às regras, a partir de uma máscara de teste. */
export function readyCutout(mask: AlphaMask = FARMER_MASK): SpotCharacterCutoutReadyContext {
  const figure = analyzeFigure(mask);
  return {
    ok: true,
    width: figure.width,
    height: figure.height,
    neckRatio: figure.neckRatio,
    face: figure.face,
    bands: figure.bands,
    alpha: (x, y) => mask.data[y * mask.width + x] ?? 0,
  };
}

/** O personagem do contexto das regras (kit e versão do descritor de teste). */
export function characterContext(
  cutout: SpotCharacterRuleContext['cutout'] = readyCutout(),
): SpotCharacterRuleContext {
  return { kitId: COMPOSE_IDS.kit, bibleVersion: 3, cutout };
}

/** O descritor de teste com o personagem no enquadramento, no retângulo e na linha do corte pedidos. */
export function descriptorWithCharacter(
  framing: SpotComposeFraming,
  rect: SpotComposeRect,
  ratio: number | null = null,
): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  const block = composeBlock(descriptor, 'character');
  block.framing = framing;
  block.rect = rect;
  block.cut = { ratio, touches: null };
  return descriptor;
}
