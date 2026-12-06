import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import type { SpotCanvasHighlight } from '../../spot-canvas/spot-canvas.props';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotDocument } from './spot-document';
import { composedEngineWindow, type ComposedEngineWindow } from './spot-composed-engine-window';
import { composedHighlightLayer } from './spot-composed-highlight-layer';
import { rectAspectOf } from './spot-rect-aspect';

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
  /** O personagem com alfa: `alpha` e a caixa da imagem do motor levada à peça, em px do quadro (pode passar da borda). */
  clip: { alpha: true; box: PxRect } | null;
  /** A camada do destaque da oferta falada (`offerBeatId` da região destacada). */
  layerOf(offerBeatId: string | null): NonNullable<SpotCanvasHighlight['layer']>;
}

/**
 * A caixa inteira da imagem do motor levada à peça (change 62, task 1.22, D-34), em px do quadro e sem cortar na borda: a
 * altura é a do retângulo do personagem dividida pela fração da altura que a figura ocupa na imagem, a largura é essa altura
 * vezes a razão da imagem, com o centro horizontal e a base do retângulo. O `SpotCanvas` desenha o clipe com `contain` na
 * base e no centro da caixa, então a figura em repouso cai sobre o retângulo, o tamanho da prévia.
 */
function characterBoxOf(
  rect: { x: number; y: number; w: number; h: number },
  size: { width: number; height: number },
  window: Pick<ComposedEngineWindow, 'ratio' | 'figureHeight'>,
): PxRect {
  const height = (rect.h * size.height) / window.figureHeight;
  const width = height * window.ratio;
  const centerX = (rect.x + rect.w / 2) * size.width;
  const bottom = (rect.y + rect.h) * size.height;
  return {
    x: Math.round(centerX - width / 2),
    y: Math.round(bottom - height),
    w: Math.max(1, Math.round(width)),
    h: Math.max(1, Math.round(height)),
  };
}

/**
 * Plano da frente, personagem com alfa, `highlightSrc` e a camada do destaque do spot composto (D-20, D-24, C-5, C-14,
 * contrato da 61). `null` fora do modo novo ou num documento sem o descritor congelado: as props saem como as de hoje.
 * `aspectRatios` são as razões do motor da tomada (`null` = motor sem lista): a caixa do personagem usa a mesma janela
 * (`composedEngineWindow`) da imagem que o motor recebeu.
 */
export function composedCanvasParts(
  document: SpotDocument,
  urls: SpotComposedCanvasUrls,
  size: { width: number; height: number },
  aspectRatios: string[] | null,
): SpotComposedCanvasParts | null {
  const descriptor = document.art.kind === 'composed' ? document.art.composed?.descriptor : null;
  if (!descriptor) return null;
  const [character] = composeBlocksOf(descriptor, 'character');
  const window =
    character && composedEngineWindow(rectAspectOf(character.rect, document.art), aspectRatios);
  return {
    ...(urls.highlight ? { highlightSrc: urls.highlight } : {}),
    foreground: urls.foreground ? { src: urls.foreground } : null,
    clip:
      character && window
        ? { alpha: true, box: characterBoxOf(character.rect, size, window) }
        : null,
    layerOf: (offerBeatId) => composedHighlightLayer(descriptor, offerBeatId),
  };
}
