import { clipBox, PxRect } from '../../spot-canvas/spot-canvas.geometry';
import { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';

/** Arquivos locais das mídias das props (o mock lê do disco; o Remotion busca por http). */
export interface SpotMockFiles {
  art: string;
  clip: string;
  audio: string;
  /** PNG do plano da frente (`props.foreground`), do tamanho do quadro; obrigatório quando as props o trazem. */
  foreground?: string;
}

const hex = (value: string) => `0x${value.replace('#', '').slice(0, 6)}`;
const secs = (frames: number, fps: number) => (frames / fps).toFixed(3);
const box = (r: PxRect) => `${r.w}:${r.h}:${r.x}:${r.y}`;

/** Expressão do `geq`: mínimo das rampas lineares das bordas ativas (mesma conta de `featherAlpha`). */
export function featherMaskExpression(
  clip: NonNullable<SpotCanvasProps['clip']>,
  region: Pick<PxRect, 'w' | 'h'>,
): string | null {
  const f = clip.featherPx;
  const terms: string[] = [];
  if (clip.feather.left) terms.push(`(X+1)/${f}`);
  if (clip.feather.top) terms.push(`(Y+1)/${f}`);
  if (clip.feather.right) terms.push(`(${region.w}-X)/${f}`);
  if (clip.feather.bottom) terms.push(`(${region.h}-Y)/${f}`);
  if (terms.length === 0) return null;
  return `255*${nestMin(['1', ...terms])}`;
}

/** `min(a,b,c)` do `geq` só aceita 2 argumentos: aninha. */
function nestMin(terms: string[]): string {
  return terms.reduce((acc, t) => `min(${acc},${t})`);
}

function clipChain(clip: NonNullable<SpotCanvasProps['clip']>): string[] {
  const { region, placement } = clip;
  const chain = [
    `[1:v]scale=${placement.w}:${placement.h}:force_original_aspect_ratio=increase,crop=${placement.w}:${placement.h},format=rgba[clip]`,
    `color=c=black@0:s=${region.w}x${region.h}:r=30,format=rgba[canvas]`,
    `[canvas][clip]overlay=x=${placement.x - region.x}:y=${placement.y - region.y}:format=auto:shortest=1[fit]`,
  ];
  const mask = featherMaskExpression(clip, region);
  if (!mask) return [...chain, `[fit]copy[fg]`];
  return [
    ...chain,
    `color=c=white:s=${region.w}x${region.h}:r=30,format=gray,geq=lum='${mask}'[mask]`,
    `[fit][mask]alphamerge[fg]`,
  ];
}

/**
 * Personagem com alfa (D-18): o clipe é escalado para caber em `box` sem cortar (a mesma conta do `object-fit:
 * contain` do Remotion) e o overlay o põe na base e no centro da caixa, que pode passar das bordas do quadro.
 */
function characterChain(clip: NonNullable<SpotCanvasProps['clip']>): string[] {
  const b = clipBox(clip);
  return [
    `[1:v]scale=${b.w}:${b.h}:force_original_aspect_ratio=decrease,format=rgba[fg]`,
    `[a0][fg]overlay=x=${b.x}+(${b.w}-w)/2:y=${b.y}+${b.h}-h:format=auto:shortest=1[o0]`,
  ];
}

/** Clipe de hoje: recortado à região, com feather nas bordas internas, sobre a arte. */
function regionChain(clip: NonNullable<SpotCanvasProps['clip']>): string[] {
  return [
    ...clipChain(clip),
    `[a0][fg]overlay=x=${clip.region.x}:y=${clip.region.y}:format=auto:shortest=1[o0]`,
  ];
}

/** Camadas de cobertura e destaque: o grafo de `[base]` até `[v]`. */
function overlayFilters(props: SpotCanvasProps, start: string): string[] {
  const filters: string[] = [];
  let last = start;
  let copy = 1;
  props.layers.forEach((layer, i) => {
    if (layer.source === 'art_pixels') {
      filters.push(`[a${copy}]crop=${box(layer.box)}[l${i}]`);
      filters.push(`[${last}][l${i}]overlay=x=${layer.box.x}:y=${layer.box.y}[o${i + 1}]`);
      copy += 1;
    } else {
      const fill = layer.text?.style.bgHex ?? '#ffffff';
      filters.push(
        `[${last}]drawbox=x=${layer.box.x}:y=${layer.box.y}:w=${layer.box.w}:h=${layer.box.h}:color=${hex(fill)}@1:t=fill[o${i + 1}]`,
      );
    }
    last = `o${i + 1}`;
  });
  const framed = props.highlights.filter((h) => h.style !== 'lift');
  const marks = framed.map(
    (h) =>
      `drawbox=x=${h.box.x}:y=${h.box.y}:w=${h.box.w}:h=${h.box.h}:color=${hex(h.color)}@1:t=${h.thickness}:enable='between(t,${secs(h.fromFrame, props.fps)},${secs(h.toFrame, props.fps)})'`,
  );
  filters.push(`[${last}]${marks.length > 0 ? marks.join(',') : 'copy'}[v]`);
  return filters;
}

/** Grafo completo: arte (com cópias para os recortes pixel-exatos), clipe com feather e camadas. */
function filterGraph(props: SpotCanvasProps): string[] {
  const copies = 1 + props.layers.filter((l) => l.source === 'art_pixels').length;
  const filters = [
    copies > 1
      ? `[0:v]format=rgb24,split=${copies}${Array.from({ length: copies }, (_, i) => `[a${i}]`).join('')}`
      : '[0:v]format=rgb24[a0]',
  ];
  let base = 'a0';
  if (props.clip) {
    filters.push(...(props.clip.alpha ? characterChain(props.clip) : regionChain(props.clip)));
    base = 'o0';
  }
  if (props.foreground) {
    filters.push(`[${base}][3:v]overlay=x=0:y=0:format=auto:shortest=1[of]`);
    base = 'of';
  }
  return [...filters, ...overlayFilters(props, base)];
}

/** Quarta entrada do ffmpeg (depois da arte, do clipe e do áudio): o plano da frente, parado em loop como a arte. */
function foregroundInput(props: SpotCanvasProps, files: SpotMockFiles): string[] {
  if (!props.foreground) return [];
  if (!files.foreground) throw new Error('Plano da frente sem arquivo para o render mock');
  return ['-loop', '1', '-framerate', String(props.fps), '-i', files.foreground];
}

/**
 * Render mock do spot (`MC_PIPELINE_PROVIDER=mock`): MESMA geometria da composição, em ffmpeg —
 * arte a 1:1, clipe recortado à região com feather, camadas de cobertura por recorte pixel-exato
 * ou retângulo de fundo, moldura do destaque `frame` por `drawbox` (o `lift` não é desenhado no
 * mock: sem moldura e sem efeito; o aumento e a sombra só existem no render Remotion), o personagem
 * com alfa em `clip.box` e o plano da frente (`foreground`) logo depois do clipe — e saída
 * SEM perdas (`libx264rgb -crf 0`, rgb24), o que permite provar a diferença zero bit a bit fora da região.
 * O destaque do mock é liga/desliga (sem o easing de 4 quadros da composição).
 */
export function buildSpotMockArgs(
  props: SpotCanvasProps,
  files: SpotMockFiles,
  output: string,
): { args: string[]; durationMs: number } {
  const durationS = props.durationInFrames / props.fps;
  const args = [
    ...['-y', '-hide_banner', '-loglevel', 'error'],
    ...['-loop', '1', '-framerate', String(props.fps), '-i', files.art],
    // o decodificador nativo do VP9 descarta o alfa do WebM: só o libvpx o lê
    ...(props.clip?.alpha ? ['-c:v', 'libvpx-vp9'] : []),
    ...['-i', files.clip, '-i', files.audio],
    ...foregroundInput(props, files),
    ...['-filter_complex', filterGraph(props).join(';'), '-map', '[v]', '-map', '2:a'],
    ...['-t', durationS.toFixed(3)],
    ...['-c:v', 'libx264rgb', '-crf', '0', '-pix_fmt', 'rgb24', '-r', String(props.fps)],
    ...['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output],
  ];
  return { args, durationMs: Math.round(durationS * 1000) };
}
