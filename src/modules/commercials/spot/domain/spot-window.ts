/**
 * Alinhamento da janela do clipe (design 10.6, passo 3): funções PURAS sobre miniaturas em tons de
 * cinza (128 px); o ingest extrai os quadros com ffmpeg e este arquivo estima onde o clipe cai na
 * entrada enviada.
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

function sample(
  map: Float32Array,
  size: { width: number; height: number },
  point: { x: number; y: number },
): number {
  const { width, height } = size;
  const { x, y } = point;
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
  edges: { ref: Float32Array; frame: Float32Array; size: { width: number; height: number } },
  t: Transform,
  stride: number,
): number {
  const { ref, frame, size } = edges;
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
      const a = sample(ref, size, {
        x: cx + (x - cx) / t.scale - t.txPx,
        y: cy + (y - cy) / t.scale - t.tyPx,
      });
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

type Scored = Transform & { score: number };
type Scorer = (t: Transform, stride: number) => number;

/** Melhor transformação (a primeira vence o empate) entre as candidatas, partindo de `start`. */
function bestOf(start: Scored, candidates: Transform[], score: Scorer, stride: number): Scored {
  let best = start;
  for (const t of candidates) {
    const value = score(t, stride);
    if (value > best.score) best = { ...t, score: value };
  }
  return best;
}

const scalesAt = (txPx: number, tyPx: number): Transform[] =>
  SCALES.map((scale) => ({ scale, txPx, tyPx }));

/** Grade grossa de deslocamentos (linha a linha) na escala dada. */
function shiftGrid(scale: number): Transform[] {
  const steps: number[] = [];
  for (let v = -SHIFT_RANGE_PX; v <= SHIFT_RANGE_PX; v += COARSE_STEP_PX) steps.push(v);
  return steps.flatMap((tyPx) => steps.map((txPx) => ({ scale, txPx, tyPx })));
}

/** Refino fino: escala ±1 passo e deslocamento ±1 px em volta do melhor da busca grossa. */
function refineAround(coarse: Transform): Transform[] {
  const out: Transform[] = [];
  for (const ds of [-WINDOW_SCALE_STEP, 0, WINDOW_SCALE_STEP]) {
    for (const dy of [-1, 0, 1]) {
      for (const dx of [-1, 0, 1]) {
        out.push({ scale: coarse.scale + ds, txPx: coarse.txPx + dx, tyPx: coarse.tyPx + dy });
      }
    }
  }
  return out;
}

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
  const edges = { ref: edgeMap(reference), frame: edgeMap(frame), size };
  const score: Scorer = (t, stride) => correlate(edges, t, stride);
  // 1) escala com deslocamento zero; 2) deslocamento na melhor escala; 3) escala de novo; 4) refino de 1 px
  const byScale = bestOf({ scale: 1, txPx: 0, tyPx: 0, score: -1 }, scalesAt(0, 0), score, 2);
  const byShift = bestOf(byScale, shiftGrid(byScale.scale), score, 2);
  const coarse = bestOf(byShift, scalesAt(byShift.txPx, byShift.tyPx), score, 2);
  const best = bestOf({ ...coarse, score: -1 }, refineAround(coarse), score, 1);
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
