/**
 * Validação de enquadramento do clipe (design 10.6, passo 4): caixa do movimento e bordas da região.
 * Funções PURAS sobre miniaturas em tons de cinza; local, US$ 0, no estilo de `mc-cutout-quality.ts`.
 */
import { GrayImage } from './spot-window';

export interface FractionBoxLike {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_MOTION_STD = 6;

/**
 * Caixa do movimento: desvio-padrão temporal por pixel entre os quadros; pixels acima de
 * `max(6, 30 % do percentil 99)` formam a máscara e linhas/colunas com < 2 pixels (ruído) não
 * contam. `null` quando nada se mexe (clipe parado, problema de qualidade, não de enquadramento).
 */
export function motionBox(frames: GrayImage[]): FractionBoxLike | null {
  if (frames.length < 2) return null;
  const { width, height } = frames[0];
  const std = temporalStd(frames);
  const sorted = Float32Array.from(std).sort();
  const p99 = sorted[Math.floor((sorted.length - 1) * 0.99)];
  if (p99 < MIN_MOTION_STD) return null;
  const threshold = Math.max(MIN_MOTION_STD, p99 * 0.3);
  const rows = new Uint32Array(height);
  const cols = new Uint32Array(width);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (std[y * width + x] > threshold) {
        rows[y] += 1;
        cols[x] += 1;
      }
    }
  }
  const yRange = span(rows);
  const xRange = span(cols);
  if (!yRange || !xRange) return null;
  return {
    x: xRange[0] / width,
    y: yRange[0] / height,
    w: (xRange[1] - xRange[0] + 1) / width,
    h: (yRange[1] - yRange[0] + 1) / height,
  };
}

function temporalStd(frames: GrayImage[]): Float32Array {
  const size = frames[0].width * frames[0].height;
  const out = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    let sum = 0;
    let sumSq = 0;
    for (const frame of frames) {
      sum += frame.data[i];
      sumSq += frame.data[i] * frame.data[i];
    }
    const mean = sum / frames.length;
    out[i] = Math.sqrt(Math.max(0, sumSq / frames.length - mean * mean));
  }
  return out;
}

function span(counts: Uint32Array): [number, number] | null {
  let first = -1;
  let last = -1;
  counts.forEach((count, i) => {
    if (count < 2) return;
    if (first < 0) first = i;
    last = i;
  });
  return first < 0 ? null : [first, last];
}

export type FrameEdge = 'left' | 'right' | 'top' | 'bottom';

/** Bordas da região que coincidem com a borda do quadro da arte (nelas encostar é natural). */
export function regionFrameEdges(
  region: FractionBoxLike,
  fullFrame: boolean,
  tolerance = 0.005,
): Record<FrameEdge, boolean> {
  if (fullFrame) return { left: true, right: true, top: true, bottom: true };
  return {
    left: region.x <= tolerance,
    top: region.y <= tolerance,
    right: region.x + region.w >= 1 - tolerance,
    bottom: region.y + region.h >= 1 - tolerance,
  };
}

export const FRAMING_EDGE_MARGIN = 0.02;
const EDGE_LABEL: Record<FrameEdge, string> = {
  left: 'esquerda',
  right: 'direita',
  top: 'topo',
  bottom: 'base',
};

export interface FramingResult {
  ok: boolean;
  reason?: 'CROPPED_EDGE' | 'LOW_ALIGN_SCORE' | 'CUTOUT_LEFTOVER';
  /** pt-BR: aparece na revisão (aviso, ou o motivo da tomada não ser escolhível). */
  message?: string;
  edges?: FrameEdge[];
  /** Só em `CUTOUT_LEFTOVER` (modo "Compor a peça"): os motivos da conferência de recorte. */
  cutoutReasons?: string[];
  bbox: FractionBoxLike | null;
  score: number;
}

/**
 * Reprova (`CROPPED_EDGE`) se a caixa do movimento encosta (≤ 2 %) numa borda da região que NÃO
 * coincide com a borda do quadro: o caso Q do bake-off. Alinhamento abaixo do limiar vira aviso
 * (`LOW_ALIGN_SCORE`) sem reprovar. `openEdges` (modo "Compor a peça", D-20) lista bordas que também
 * ficam livres, como a do corte do busto; o padrão `[]` é a conferência de sempre.
 */
export function judgeFraming(args: {
  bbox: FractionBoxLike | null;
  edgesOnFrame: Record<FrameEdge, boolean>;
  score: number;
  lowScore: boolean;
  openEdges?: FrameEdge[];
}): FramingResult {
  const { bbox, openEdges = [] } = args;
  const edges: FrameEdge[] = [];
  if (bbox) {
    const touches: Record<FrameEdge, boolean> = {
      left: bbox.x <= FRAMING_EDGE_MARGIN,
      top: bbox.y <= FRAMING_EDGE_MARGIN,
      right: bbox.x + bbox.w >= 1 - FRAMING_EDGE_MARGIN,
      bottom: bbox.y + bbox.h >= 1 - FRAMING_EDGE_MARGIN,
    };
    (Object.keys(touches) as FrameEdge[]).forEach((edge) => {
      if (touches[edge] && !args.edgesOnFrame[edge] && !openEdges.includes(edge)) edges.push(edge);
    });
  }
  if (edges.length > 0) {
    return {
      ok: false,
      reason: 'CROPPED_EDGE',
      message: `O personagem ficou cortado na janela (movimento encostado na borda ${edges
        .map((e) => EDGE_LABEL[e])
        .join(' e ')}). Escolha a outra gravação ou peça outra.`,
      edges,
      bbox,
      score: args.score,
    };
  }
  if (args.lowScore) {
    return {
      ok: true,
      reason: 'LOW_ALIGN_SCORE',
      message:
        'Não foi possível alinhar o vídeo com a arte com segurança. Confira a emenda na revisão.',
      bbox,
      score: args.score,
    };
  }
  return { ok: true, bbox, score: args.score };
}
