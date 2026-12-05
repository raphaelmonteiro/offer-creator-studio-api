import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import type { SpotCanvasHighlight } from '../../spot-canvas/spot-canvas.props';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotDocument } from './spot-document';
import { composedHighlightLayer } from './spot-composed-highlight-layer';

/** As URLs que só o spot composto tem (a montagem as acha nos assets do documento). */
export interface SpotComposedCanvasUrls {
  /** O plano da frente (PNG com alfa do tamanho do quadro); `null`/ausente = a peça não tem blocos na frente do personagem. */
  foreground?: string | null;
  /** A arte achatada, de onde o destaque `lift` tira os pixels do card (`highlightSrc`). */
  highlight?: string;
}

/** O que o spot composto acrescenta às props do `SpotCanvas` (change 62, task 1.9); os outros modos não recebem nada disso. */
export interface SpotComposedCanvasParts {
  highlightSrc?: string;
  foreground: { src: string } | null;
  /** O personagem com alfa: `alpha` e a caixa do bloco em px do quadro (pode passar da borda). */
  clip: { alpha: true; box: PxRect } | null;
  /** A camada do destaque da oferta falada (`offerBeatId` da região destacada). */
  layerOf(offerBeatId: string | null): NonNullable<SpotCanvasHighlight['layer']>;
}

/** O retângulo do bloco em px do quadro, sem cortar na borda (o personagem pode passar dela). */
function characterBoxOf(
  rect: { x: number; y: number; w: number; h: number },
  size: { width: number; height: number },
): PxRect {
  return {
    x: Math.round(rect.x * size.width),
    y: Math.round(rect.y * size.height),
    w: Math.max(1, Math.round(rect.w * size.width)),
    h: Math.max(1, Math.round(rect.h * size.height)),
  };
}

/**
 * Plano da frente, personagem com alfa, `highlightSrc` e a camada do destaque do spot composto (D-20, D-24, C-5, C-14,
 * contrato da 61). `null` fora do modo novo ou num documento sem o descritor congelado: as props saem como as de hoje.
 */
export function composedCanvasParts(
  document: SpotDocument,
  urls: SpotComposedCanvasUrls,
  size: { width: number; height: number },
): SpotComposedCanvasParts | null {
  const descriptor = document.art.kind === 'composed' ? document.art.composed?.descriptor : null;
  if (!descriptor) return null;
  const [character] = composeBlocksOf(descriptor, 'character');
  return {
    ...(urls.highlight ? { highlightSrc: urls.highlight } : {}),
    foreground: urls.foreground ? { src: urls.foreground } : null,
    clip: character ? { alpha: true, box: characterBoxOf(character.rect, size) } : null,
    layerOf: (offerBeatId) => composedHighlightLayer(descriptor, offerBeatId),
  };
}
