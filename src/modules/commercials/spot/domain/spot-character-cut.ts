import { EDGE_TOUCH } from './spot-region-guard';
import { rowSpansOf } from './spot-character-figure';
import { alphaMaskOf } from './spot-character-mask';
import type {
  SpotComposeBlock,
  SpotComposeCharacterBlock,
  SpotComposeCutTouches,
  SpotComposeDescriptor,
  SpotComposeEdge,
  SpotComposeFraming,
  SpotComposeRect,
} from './spot-compose-descriptor';

/**
 * O corte do personagem no servidor (change 61, D-1, D-2, D-4): a figura do motor pelo enquadramento, "cortado na
 * borda" pela posição e onde a linha do corte encosta. Puro; a tela repete a mesma conta.
 */

/** Imagem RGBA crua (4 bytes por pixel, linha a linha). */
export interface RawFigure {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Quantas linhas a linha do corte deixa: `round(ratio × altura)`, ao menos uma e no máximo a figura toda. */
export function cutRowCount(height: number, ratio: number): number {
  return Math.min(height, Math.max(1, Math.round(ratio * height)));
}

/**
 * A figura cortada na linha: as primeiras `round(ratio × altura)` linhas, aparadas à largura da silhueta dessas
 * linhas (a última linha é a do corte). Sem custo e sem sorteio: o mesmo corte dá os mesmos bytes.
 */
export function cutFigureRaw(figure: RawFigure, ratio: number): RawFigure {
  const rows = cutRowCount(figure.height, ratio);
  const spans = rowSpansOf(alphaMaskOf(figure)).slice(0, rows);
  const left = Math.min(...spans.filter(Boolean).map((span) => span[0]), figure.width);
  const right = Math.max(...spans.filter(Boolean).map((span) => span[1]), left);
  const [from, width] = right > left ? [left, right - left] : [0, figure.width];
  const data = new Uint8Array(width * rows * 4);
  for (let y = 0; y < rows; y += 1) {
    const source = (y * figure.width + from) * 4;
    data.set(figure.data.subarray(source, source + width * 4), y * width * 4);
  }
  return { data, width, height: rows };
}

/**
 * A figura que o motor recebe: inteira (a mesma, pixel a pixel) em `full` e `edge_cut`, cortada na linha em
 * `half_body` e `bust`.
 */
export function engineFigureOf(
  figure: RawFigure,
  framing: SpotComposeFraming,
  cutRatio: number | null,
): RawFigure {
  if (framing !== 'half_body' && framing !== 'bust') return figure;
  if (cutRatio === null) throw new Error(`O enquadramento "${framing}" precisa de cut.ratio.`);
  return cutFigureRaw(figure, cutRatio);
}

/** Quanto o retângulo passa de cada borda da peça (fração da peça; negativo = folga). Na ordem do empate: baixo, cima, esquerda, direita. */
function overshoots(rect: SpotComposeRect): Array<[SpotComposeEdge, number]> {
  return [
    ['bottom', rect.y + rect.h - 1],
    ['top', -rect.y],
    ['left', -rect.x],
    ['right', rect.x + rect.w - 1],
  ];
}

/**
 * A borda da peça que corta o personagem inteiro (D-1): a que o retângulo passa por mais de 1 % (`EDGE_TOUCH`);
 * com mais de uma, a que passa mais, e no empate a de baixo. `null` quando está todo dentro, ou passa só até 1 %.
 */
export function pieceEdgeCutOf(rect: SpotComposeRect): SpotComposeEdge | null {
  let best: [SpotComposeEdge, number] | null = null;
  for (const entry of overshoots(rect)) {
    if (entry[1] > EDGE_TOUCH + 1e-9 && (!best || entry[1] > best[1] + 1e-9)) best = entry;
  }
  return best ? best[0] : null;
}

type HorizontalEdge = 'top' | 'bottom';
interface Candidate {
  touch: SpotComposeCutTouches;
  y: number;
}

const STACKED_TYPES = new Set<SpotComposeBlock['type']>(['header', 'offers', 'footer']);

function crossesHorizontally(a: SpotComposeRect, b: SpotComposeRect): boolean {
  return a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9;
}

/** As bordas horizontais onde a linha pode encostar: as da peça e as dos blocos visíveis que ela cruza na horizontal. */
function candidatesOf(
  descriptor: SpotComposeDescriptor,
  character: SpotComposeCharacterBlock,
): Candidate[] {
  const candidates: Candidate[] = [
    { touch: { kind: 'piece_edge', edge: 'bottom' }, y: 1 },
    { touch: { kind: 'piece_edge', edge: 'top' }, y: 0 },
  ];
  for (const block of descriptor.blocks) {
    if (!STACKED_TYPES.has(block.type) || !block.visible) continue;
    if (!crossesHorizontally(character.rect, block.rect)) continue;
    const edges: Array<[HorizontalEdge, number]> = [
      ['top', block.rect.y],
      ['bottom', block.rect.y + block.rect.h],
    ];
    for (const [edge, y] of edges) {
      candidates.push({ touch: { kind: 'block_edge', edge, blockId: block.id }, y });
    }
  }
  return candidates;
}

/**
 * Onde a linha do corte (a base do retângulo do busto ou do meio corpo) encosta, pela geometria (D-4): a borda
 * horizontal mais perto, a até 1 % (`EDGE_TOUCH`), da peça ou de um bloco visível (topo, cards, rodapé) que a linha
 * cruza na horizontal. No empate vale a da peça (a de baixo antes da de cima) e depois a do bloco, na ordem do
 * descritor. `null` quando está solta.
 */
export function cutLineTouchOf(
  descriptor: SpotComposeDescriptor,
  character: SpotComposeCharacterBlock,
): SpotComposeCutTouches | null {
  const line = character.rect.y + character.rect.h;
  let best: Candidate | null = null;
  for (const candidate of candidatesOf(descriptor, character)) {
    const gap = Math.abs(line - candidate.y);
    if (gap > EDGE_TOUCH + 1e-9) continue;
    if (!best || gap < Math.abs(line - best.y) - 1e-9) best = candidate;
  }
  return best ? best.touch : null;
}
