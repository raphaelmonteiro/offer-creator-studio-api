import { PxRect } from './spot-canvas.geometry';

/** Estilo do texto desenhado por código (preço/nome novo do `update_offer`, design D3). */
export interface SpotCanvasTextStyle {
  fontFamily: string;
  weight: number;
  colorHex: string;
  bgHex: string;
  align: 'left' | 'center' | 'right';
}

/** Camada de cobertura desenhada POR CIMA do clipe (design 10.7, item 3). */
export interface SpotCanvasLayer {
  id: string;
  source: 'art_pixels' | 'text' | 'image';
  /** Retângulo da camada (já com a folga de 4 px). */
  box: PxRect;
  text?: { value: string; style: SpotCanvasTextStyle };
  imageSrc?: string;
}

export interface SpotCanvasHighlight {
  id: string;
  box: PxRect;
  fromFrame: number;
  toFrame: number;
  color: string;
  thickness: number;
  /**
   * Ausente = `'frame'` (a moldura de hoje). `'lift'`: recorte da arte na caixa que cresce até 1,04×
   * pelo centro, com sombra (60, D-19); `color` e `thickness` não valem para ele.
   */
  style?: 'frame' | 'lift';
}

const HIGHLIGHT_STYLES: ReadonlyArray<string> = ['frame', 'lift'];

/** Props da composição `SpotCanvas` (JSON puro: vão por `inputProps`). */
export type SpotCanvasProps = {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  /** URL http da arte ORIGINAL (a camada 0 é ela, a 1:1). */
  artSrc: string;
  /**
   * Fonte dos pixels do destaque `lift`. Ausente = `artSrc` (os pixels de hoje); presente e vazio é
   * recusado. A 62 o preenche com a arte achatada no spot composto (o card fica no plano da frente).
   */
  highlightSrc?: string;
  /** Clipe do personagem; `null` desenha só a arte (quadro de teste). */
  clip: null | {
    src: string;
    /** Retângulo da região do personagem: o clipe é recortado a ele. */
    region: PxRect;
    /** Onde o clipe é desenhado (região, ou deslocado pela janela do ingest). */
    placement: PxRect;
    featherPx: number;
    feather: { left: boolean; top: boolean; right: boolean; bottom: boolean };
  };
  audioSrc: string;
  layers: SpotCanvasLayer[];
  highlights: SpotCanvasHighlight[];
  /** Fundo animado: só para arte do Chroma (1 preset); `none` em PNG enviado. */
  background: 'none' | 'chroma_default';
  vignette: boolean;
};

const finitePositive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0;

function rectIssue(name: string, rect: PxRect | undefined, p: SpotCanvasProps): string | null {
  if (!rect) return `${name} ausente`;
  const ok =
    [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) &&
    rect.w > 0 &&
    rect.h > 0 &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.x + rect.w <= p.width + 1 &&
    rect.y + rect.h <= p.height + 1;
  return ok ? null : `${name} fora do quadro`;
}

function layerIssues(layer: SpotCanvasLayer, props: SpotCanvasProps): string[] {
  const issues: string[] = [];
  const box = rectIssue(`camada ${layer.id}`, layer.box, props);
  if (box) issues.push(box);
  if (layer.source === 'text' && !layer.text?.value.trim()) {
    issues.push(`camada ${layer.id} sem texto`);
  }
  if (layer.source === 'image' && !layer.imageSrc) issues.push(`camada ${layer.id} sem imagem`);
  return issues;
}

function highlightIssues(h: SpotCanvasHighlight, props: SpotCanvasProps): string[] {
  const issues: string[] = [];
  if (h.toFrame <= h.fromFrame) issues.push(`destaque ${h.id} com intervalo vazio`);
  if (h.style !== undefined && !HIGHLIGHT_STYLES.includes(h.style)) {
    issues.push(`destaque ${h.id} com estilo desconhecido (${String(h.style)})`);
  }
  const box = rectIssue(`destaque ${h.id}`, h.box, props);
  if (box) issues.push(box);
  return issues;
}

function clipIssues(clip: NonNullable<SpotCanvasProps['clip']>, props: SpotCanvasProps): string[] {
  const issues: string[] = [];
  const region = rectIssue('região do clipe', clip.region, props);
  if (region) issues.push(region);
  if (!clip.src) issues.push('clipe sem URL');
  return issues;
}

function highlightSrcIssues(props: SpotCanvasProps): string[] {
  return props.highlightSrc !== undefined && !props.highlightSrc
    ? ['fonte do destaque (highlightSrc) vazia']
    : [];
}

/** Validação manual das props (sem `zod` novo, design 10.7): lista de problemas, vazia = válidas. */
export function spotCanvasPropsIssues(props: SpotCanvasProps): string[] {
  const issues: string[] = [];
  if (![props.width, props.height, props.fps, props.durationInFrames].every(finitePositive)) {
    issues.push('dimensões, fps ou duração inválidos');
  }
  if (props.width % 2 !== 0 || props.height % 2 !== 0) issues.push('dimensões precisam ser pares');
  if (!props.artSrc) issues.push('arte sem URL');
  if (!props.audioSrc) issues.push('áudio sem URL');
  issues.push(...highlightSrcIssues(props));
  if (props.clip) issues.push(...clipIssues(props.clip, props));
  for (const layer of props.layers) issues.push(...layerIssues(layer, props));
  for (const h of props.highlights) issues.push(...highlightIssues(h, props));
  return issues;
}
