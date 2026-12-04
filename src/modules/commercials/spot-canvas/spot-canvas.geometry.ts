/**
 * Geometria pura do `SpotCanvas` (design 10.7): frações da arte → pixels, feather, janela do clipe
 * e destaque. Sem Remotion, React nem Nest: a MESMA geometria alimenta a composição, o render mock
 * por ffmpeg e o teste de diferença zero fora da região.
 */

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FractionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SPOT_CANVAS_ID = 'SpotCanvas';
export const SPOT_CANVAS_FPS = 30;
/** Maior lado da composição (design 10.7). */
export const SPOT_CANVAS_MAX_SIDE = 1920;
/** Folga em volta de cada bloco coberto, em pixels da arte (a mesma da validação da região). */
export const SPOT_CANVAS_GAP_PX = 4;
/** Cor do destaque do beat (E5-lite). */
export const SPOT_HIGHLIGHT_COLOR = '#E11D48';
/** Quadros de entrada/saída do destaque (easing curto). */
export const SPOT_HIGHLIGHT_EASE_FRAMES = 4;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Dimensões da composição: a arte 1:1 até 1920 no maior lado (reduz uniformemente acima disso), pares. */
export function outputSize(art: { widthPx: number; heightPx: number }): {
  width: number;
  height: number;
  scale: number;
} {
  const longest = Math.max(art.widthPx, art.heightPx);
  const scale = longest > SPOT_CANVAS_MAX_SIDE ? SPOT_CANVAS_MAX_SIDE / longest : 1;
  return { width: even(art.widthPx * scale), height: even(art.heightPx * scale), scale };
}

/** Ruído de ponto flutuante de frações como 0.1 + 0.2 não pode virar 1 px a mais. */
const EPS = 1e-6;

/** Fração da arte → pixels da composição (inteiros, dentro do quadro). */
export function fractionToPx(box: FractionBox, size: { width: number; height: number }): PxRect {
  const x = Math.min(size.width - 1, Math.max(0, Math.floor(box.x * size.width + EPS)));
  const y = Math.min(size.height - 1, Math.max(0, Math.floor(box.y * size.height + EPS)));
  const right = Math.min(
    size.width,
    Math.max(x + 1, Math.ceil((box.x + box.w) * size.width - EPS)),
  );
  const bottom = Math.min(
    size.height,
    Math.max(y + 1, Math.ceil((box.y + box.h) * size.height - EPS)),
  );
  return { x, y, w: right - x, h: bottom - y };
}

/** Caixa onde o clipe é desenhado: `box` (o personagem com alfa, que pode passar das bordas, D-18) ou a região. */
export function clipBox(clip: { region: PxRect; box?: PxRect }): PxRect {
  return clip.box ?? clip.region;
}

/** `true` se alguma parte do retângulo cai dentro do quadro (encostar na borda sem entrar não conta). */
export function rectIntersectsFrame(
  rect: PxRect,
  size: { width: number; height: number },
): boolean {
  return rect.x < size.width && rect.y < size.height && rect.x + rect.w > 0 && rect.y + rect.h > 0;
}

/** Cresce o retângulo pela folga, sem sair do quadro. */
export function growRect(
  rect: PxRect,
  by: number,
  size: { width: number; height: number },
): PxRect {
  const x = Math.max(0, rect.x - by);
  const y = Math.max(0, rect.y - by);
  const right = Math.min(size.width, rect.x + rect.w + by);
  const bottom = Math.min(size.height, rect.y + rect.h + by);
  return { x, y, w: right - x, h: bottom - y };
}

/** Feather de `round(24 × largura/1080)` px (E5-lite). */
export function featherPx(widthPx: number): number {
  return Math.max(1, Math.round((24 * widthPx) / 1080));
}

/** Espessura da moldura do destaque: `max(4, round(10 × largura/1080))` px. */
export function highlightThickness(widthPx: number): number {
  return Math.max(4, Math.round((10 * widthPx) / 1080));
}

export interface FeatherEdges {
  left: boolean;
  top: boolean;
  right: boolean;
  bottom: boolean;
}

/** Feather só nas bordas internas: as que coincidem com a borda do quadro ficam secas. */
export function featherEdges(
  region: PxRect,
  size: { width: number; height: number },
): FeatherEdges {
  return {
    left: region.x > 0,
    top: region.y > 0,
    right: region.x + region.w < size.width,
    bottom: region.y + region.h < size.height,
  };
}

/** Opacidade (0..1) do feather no pixel (x, y) LOCAL à região: rampa linear a partir das bordas ativas. */
export function featherAlpha(
  local: { x: number; y: number },
  region: Pick<PxRect, 'w' | 'h'>,
  edges: FeatherEdges,
  feather: number,
): number {
  const ramp = (distance: number) => Math.min(1, (distance + 1) / feather);
  let alpha = 1;
  if (edges.left) alpha = Math.min(alpha, ramp(local.x));
  if (edges.top) alpha = Math.min(alpha, ramp(local.y));
  if (edges.right) alpha = Math.min(alpha, ramp(region.w - 1 - local.x));
  if (edges.bottom) alpha = Math.min(alpha, ramp(region.h - 1 - local.y));
  return alpha;
}

/** `durationInFrames` = teto de `totalMs × fps / 1000` (o áudio mestre manda). */
export function durationFrames(totalMs: number, fps: number = SPOT_CANVAS_FPS): number {
  return Math.max(1, Math.ceil((totalMs * fps) / 1000));
}

export function msToFrame(ms: number, fps: number = SPOT_CANVAS_FPS): number {
  return Math.round((ms * fps) / 1000);
}

/**
 * Opacidade do destaque no quadro `frame` (0 fora de [from, to)): entra e sai em
 * `SPOT_HIGHLIGHT_EASE_FRAMES` quadros. Usada pela composição e pelo mock.
 */
export function highlightOpacity(frame: number, from: number, to: number): number {
  if (frame < from || frame >= to) return 0;
  const ease = Math.min(SPOT_HIGHLIGHT_EASE_FRAMES, Math.max(1, Math.floor((to - from) / 2)));
  return Math.min(1, (frame - from + 1) / ease, (to - frame) / ease);
}

/**
 * Onde o clipe é desenhado: por padrão a própria região (ou o quadro inteiro em `full_frame`);
 * com a janela estimada no ingest (`scale`, `dx`, `dy`, 1.10) o clipe é deslocado/escalado de
 * forma UNIFORME — o personagem nunca é esticado.
 */
export function clipPlacement(
  region: PxRect,
  window?: { scale: number; dx: number; dy: number },
): PxRect {
  if (!window) return region;
  const w = Math.round(region.w * window.scale);
  const h = Math.round(region.h * window.scale);
  return {
    x: Math.round(region.x + (region.w - w) / 2 + window.dx),
    y: Math.round(region.y + (region.h - h) / 2 + window.dy),
    w,
    h,
  };
}

/** Margem interna (fração da largura) que o texto desenhado por código deixa na caixa (O22). */
export const TEXT_FIT_MARGIN = 0.12;

/**
 * Largura estimada do texto em "em" na DejaVu Sans (fonte do contêiner), por classe de caractere:
 * maiúsculas e dígitos largos, vírgula/ponto/espaço estreitos. O negrito 900 ganha 6 % de folga
 * (a variante mais pesada ocupa mais). Estimativa conservadora: erra para MENOS fonte, nunca mais.
 */
export function estimateTextEm(value: string, weight: number): number {
  let em = 0;
  for (const ch of value) {
    if (ch === ' ') em += 0.35;
    else if (ch === ',' || ch === '.') em += 0.38;
    else if (/[0-9$%]/.test(ch)) em += 0.7;
    else if (/[A-ZÀ-Þ]/.test(ch)) em += 0.8;
    else em += 0.66;
  }
  const bold = weight >= 700 ? 1 : 0.92;
  return em * bold * (weight >= 900 ? 1.06 : 1);
}

/**
 * Corpo (px) do texto de uma linha só dentro da caixa: o menor entre a altura útil (70 %) e a
 * largura que sobra depois da margem. A caixa não muda; a fonte é que encolhe até caber (O22).
 */
export function fitTextFontSize(
  box: { w: number; h: number },
  value: string,
  weight: number,
): number {
  const em = Math.max(1, estimateTextEm(value, weight));
  const byWidth = (box.w * (1 - TEXT_FIT_MARGIN)) / em;
  return Math.max(8, Math.floor(Math.min(box.h * 0.7, byWidth)));
}
