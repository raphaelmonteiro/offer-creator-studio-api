/**
 * Alinhamento da janela e validação de enquadramento do clipe (design 10.6, passos 3 e 4). Funções
 * PURAS sobre miniaturas em tons de cinza (128 px): o ingest extrai os quadros com ffmpeg, e este
 * arquivo decide. Local, US$ 0, no estilo de `mc-cutout-quality.ts`.
 */
export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface WindowEstimate {
  /** O clipe mostra a entrada ampliada `scale` vezes (OmniHuman ≈ 1,02 a 1,025 [V]). */
  scale: number;
  /** Deslocamento do conteúdo, em fração do quadro. */
  tx: number;
  ty: number;
  /** Correlação cruzada normalizada de bordas, 0..1. */
  score: number;
}

export const WINDOW_SCALE_MIN = 0.95;
export const WINDOW_SCALE_MAX = 1.1;
export const WINDOW_SCALE_STEP = 0.005;
/** Deslocamento máximo testado (px da miniatura) e passo da busca grossa. */
const SHIFT_RANGE_PX = 10;
const COARSE_STEP_PX = 2;

/** Magnitude do gradiente (|gx| + |gy|); borda do quadro fica 0. */
export function edgeMap(image: GrayImage): Float32Array {
  const { data, width, height } = image;
  const out = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      out[i] = Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + width] - data[i - width]);
    }
  }
  return out;
}

function sample(map: Float32Array, width: number, height: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return -1;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const top = map[y0 * width + x0] * (1 - fx) + map[y0 * width + x1] * fx;
  const bottom = map[y1 * width + x0] * (1 - fx) + map[y1 * width + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

interface Transform {
  scale: number;
  txPx: number;
  tyPx: number;
}

/** Correlação normalizada entre a borda da entrada transformada e a borda do quadro do clipe. */
function correlate(
  ref: Float32Array,
  frame: Float32Array,
  size: { width: number; height: number },
  t: Transform,
  stride: number,
): number {
  const { width, height } = size;
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  let n = 0;
  let sa = 0;
  let sb = 0;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const a = sample(
        ref,
        width,
        height,
        cx + (x - cx) / t.scale - t.txPx,
        cy + (y - cy) / t.scale - t.tyPx,
      );
      if (a < 0) continue;
      const b = frame[y * width + x];
      n += 1;
      sa += a;
      sb += b;
      sab += a * b;
      saa += a * a;
      sbb += b * b;
    }
  }
  const total = Math.ceil(width / stride) * Math.ceil(height / stride);
  if (n < total * 0.5) return 0;
  const cov = sab - (sa * sb) / n;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  if (va <= 1e-6 || vb <= 1e-6) return 0;
  return Math.max(0, cov / Math.sqrt(va * vb));
}

const SCALES = Array.from(
  { length: Math.round((WINDOW_SCALE_MAX - WINDOW_SCALE_MIN) / WINDOW_SCALE_STEP) + 1 },
  (_, i) => Math.round((WINDOW_SCALE_MIN + i * WINDOW_SCALE_STEP) * 1000) / 1000,
);

/**
 * Janela que leva o 1º quadro do clipe de volta à entrada enviada: escala 0,95–1,10 em passos de
 * 0,005 e deslocamento até ±10 px (grade grossa, depois refino de 1 px). `reference` e `frame`
 * têm o MESMO tamanho (o chamador reamostra o quadro para o tamanho da entrada).
 */
export function estimateWindow(reference: GrayImage, frame: GrayImage): WindowEstimate {
  if (reference.width !== frame.width || reference.height !== frame.height) {
    throw new Error('estimateWindow: miniaturas de tamanhos diferentes');
  }
  const size = { width: reference.width, height: reference.height };
  const ref = edgeMap(reference);
  const target = edgeMap(frame);
  const score = (t: Transform, stride: number) => correlate(ref, target, size, t, stride);
  let best: Transform & { score: number } = { scale: 1, txPx: 0, tyPx: 0, score: -1 };
  // 1) escala com deslocamento zero; 2) deslocamento na melhor escala; 3) refino de 1 px
  for (const scale of SCALES) {
    const t = { scale, txPx: 0, tyPx: 0 };
    const value = score(t, 2);
    if (value > best.score) best = { ...t, score: value };
  }
  const byScale = best;
  for (let ty = -SHIFT_RANGE_PX; ty <= SHIFT_RANGE_PX; ty += COARSE_STEP_PX) {
    for (let tx = -SHIFT_RANGE_PX; tx <= SHIFT_RANGE_PX; tx += COARSE_STEP_PX) {
      const t = { scale: byScale.scale, txPx: tx, tyPx: ty };
      const value = score(t, 2);
      if (value > best.score) best = { ...t, score: value };
    }
  }
  for (const scale of SCALES) {
    const t = { scale, txPx: best.txPx, tyPx: best.tyPx };
    const value = score(t, 2);
    if (value > best.score) best = { ...t, score: value };
  }
  const coarse = best;
  best = { ...coarse, score: -1 };
  for (const ds of [-WINDOW_SCALE_STEP, 0, WINDOW_SCALE_STEP]) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const t = { scale: coarse.scale + ds, txPx: coarse.txPx + dx, tyPx: coarse.tyPx + dy };
        const value = score(t, 1);
        if (value > best.score) best = { ...t, score: value };
      }
    }
  }
  return {
    scale: Math.round(best.scale * 1000) / 1000,
    tx: best.txPx / size.width,
    ty: best.tyPx / size.height,
    score: Math.max(0, best.score),
  };
}

export interface ClipWindow {
  scale: number;
  dx: number;
  dy: number;
  score: number;
}

/**
 * Janela em termos do `clipPlacement` do `SpotCanvas` (px da arte): desenhar o clipe a `1/scale`
 * com o deslocamento oposto devolve o conteúdo ao lugar da entrada. Abaixo do limiar: ajuste
 * uniforme "cobrir" (escala 1, sem deslocamento); o personagem nunca é esticado.
 */
export function windowToPlacement(
  estimate: WindowEstimate,
  regionPx: { w: number; h: number },
  minScore: number,
): ClipWindow & { lowScore: boolean } {
  if (estimate.score < minScore) {
    return { scale: 1, dx: 0, dy: 0, score: estimate.score, lowScore: true };
  }
  return {
    scale: Math.round((1 / estimate.scale) * 1000) / 1000,
    dx: Math.round(-estimate.tx * regionPx.w),
    dy: Math.round(-estimate.ty * regionPx.h),
    score: estimate.score,
    lowScore: false,
  };
}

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
  reason?: 'CROPPED_EDGE' | 'LOW_ALIGN_SCORE';
  /** pt-BR: aparece na revisão (aviso, ou o motivo da tomada não ser escolhível). */
  message?: string;
  edges?: FrameEdge[];
  bbox: FractionBoxLike | null;
  score: number;
}

/**
 * Reprova (`CROPPED_EDGE`) se a caixa do movimento encosta (≤ 2 %) numa borda da região que NÃO
 * coincide com a borda do quadro: o caso Q do bake-off. Alinhamento abaixo do limiar vira aviso
 * (`LOW_ALIGN_SCORE`) sem reprovar.
 */
export function judgeFraming(args: {
  bbox: FractionBoxLike | null;
  edgesOnFrame: Record<FrameEdge, boolean>;
  score: number;
  lowScore: boolean;
}): FramingResult {
  const { bbox } = args;
  const edges: FrameEdge[] = [];
  if (bbox) {
    const touches: Record<FrameEdge, boolean> = {
      left: bbox.x <= FRAMING_EDGE_MARGIN,
      top: bbox.y <= FRAMING_EDGE_MARGIN,
      right: bbox.x + bbox.w >= 1 - FRAMING_EDGE_MARGIN,
      bottom: bbox.y + bbox.h >= 1 - FRAMING_EDGE_MARGIN,
    };
    (Object.keys(touches) as FrameEdge[]).forEach((edge) => {
      if (touches[edge] && !args.edgesOnFrame[edge]) edges.push(edge);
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
