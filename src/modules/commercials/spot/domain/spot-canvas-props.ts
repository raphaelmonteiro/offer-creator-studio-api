import {
  clipPlacement,
  durationFrames,
  featherEdges,
  featherPx,
  fractionToPx,
  growRect,
  highlightThickness,
  msToFrame,
  outputSize,
  SPOT_CANVAS_FPS,
  SPOT_CANVAS_GAP_PX,
  SPOT_HIGHLIGHT_COLOR,
} from '../../spot-canvas/spot-canvas.geometry';
import { SpotCanvasLayer, SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { SpotCompiled } from './spot-compiled';
import { composedCanvasParts, SpotComposedCanvasUrls } from './spot-composed-canvas-parts';
import { SpotCoverageRegion, SpotDocument } from './spot-document';

/**
 * Texto desenhado por código numa camada `text` (design 10.7, D3): o preço (numérico, "R$ 24,90") ou o
 * nome vêm do SNAPSHOT do beat de oferta ligado à região, nunca de campo vazio. Região sem beat ou de
 * outro tipo devolve `''` e `spotCanvasPropsIssues` recusa a camada antes do render (R23).
 */
export function layerTextValue(
  region: Pick<SpotCoverageRegion, 'kind' | 'offerBeatId'>,
  beats: SpotDocument['beats'],
): string {
  const beat = beats.find((b) => b.kind === 'offer' && b.id === region.offerBeatId);
  if (!beat || beat.kind !== 'offer') return '';
  if (region.kind === 'price') return `R$ ${beat.snapshot.price}`;
  return region.kind === 'name' ? beat.snapshot.name : '';
}

/** Faixas do card que o destaque `lift` do spot composto não desenha: a foto já é o card inteiro (60, D-19). */
const STRIP_KINDS: ReadonlyArray<string> = ['name', 'price'];

export interface BuildCanvasPropsInput {
  document: SpotDocument;
  compiled: Pick<SpotCompiled, 'totalMs' | 'highlights'>;
  /** URLs http que o navegador do render enxerga (base + `/uploads/...`). */
  urls: {
    art: string;
    clip: string;
    audio: string;
    layerImages?: Record<string, string>;
  } & SpotComposedCanvasUrls;
  /** Janela estimada no ingest (1.10); sem ela o clipe cobre a região. */
  window?: { scale: number; dx: number; dy: number };
  /**
   * Só no spot composto (change 62, task 1.22): as razões que o motor da tomada aceita (`null` ou ausente = motor sem
   * lista), de onde sai a caixa do personagem, a mesma janela da imagem que o motor recebeu.
   */
  engineAspectRatios?: string[] | null;
}

/** Camadas por cima do clipe: em `full_frame` todos os blocos; em `over_art` só os redesenhados por código. */
function layersFor(input: BuildCanvasPropsInput, size: { width: number; height: number }) {
  const { document } = input;
  const keep = (r: SpotCoverageRegion) =>
    document.mode === 'full_frame' || r.layer.source !== 'art_pixels';
  return document.coverage.regions.filter(keep).map((region): SpotCanvasLayer => {
    const box = growRect(fractionToPx(region.box, size), SPOT_CANVAS_GAP_PX, size);
    if (region.layer.source === 'text' && region.layer.textStyle) {
      const text = region.layer.textStyle;
      return {
        id: region.id,
        source: 'text',
        box,
        text: { value: layerTextValue(region, document.beats), style: text },
      };
    }
    if (region.layer.source === 'image') {
      return { id: region.id, source: 'image', box, imageSrc: input.urls.layerImages?.[region.id] };
    }
    return { id: region.id, source: 'art_pixels', box };
  });
}

/** Os destaques do roteiro compilado em px do quadro; no spot composto sem moldura (`lift`) e com a camada de D-24. */
function highlightsOf(
  input: BuildCanvasPropsInput,
  size: { width: number; height: number },
  parts: ReturnType<typeof composedCanvasParts>,
): SpotCanvasProps['highlights'] {
  const { document, compiled } = input;
  const byId = new Map(document.coverage.regions.map((r) => [r.id, r]));
  const composed = document.art.kind === 'composed';
  return compiled.highlights.flatMap((h, i) =>
    h.coverageRegionIds.flatMap((id) => {
      const target = byId.get(id);
      if (!target || (composed && STRIP_KINDS.includes(target.kind))) return [];
      return [
        {
          id: `${id}#${i}`,
          box: fractionToPx(target.box, size),
          fromFrame: msToFrame(h.fromMs),
          toFrame: Math.max(msToFrame(h.fromMs) + 1, msToFrame(h.toMs)),
          color: SPOT_HIGHLIGHT_COLOR,
          thickness: highlightThickness(size.width),
          ...(composed ? { style: 'lift' as const } : {}),
          ...(parts ? { layer: parts.layerOf(target.offerBeatId ?? null) } : {}),
        },
      ];
    }),
  );
}

/**
 * Props do `SpotCanvas` a partir do documento e do roteiro compilado (puro). A arte entra a 1:1;
 * o clipe é recortado à região (quadro inteiro em `full_frame`) com feather nas bordas internas;
 * o destaque usa a janela de fala de cada beat (`compiled.highlights`). No spot de arte composta o
 * destaque é `lift` (sem moldura), na foto do card (`:photo`) e não nas faixas `:name` e `:price`, e a arte é o plano de
 * trás: o plano da frente, o personagem com alfa (`clip.alpha` e `clip.box`, a caixa da imagem do motor levada à peça), a arte achatada em `highlightSrc` e a
 * camada de cada destaque (`under_clip` no card de bloco abaixo do personagem) entram só nele (change 62, task 1.9).
 */
export function buildSpotCanvasProps(input: BuildCanvasPropsInput): SpotCanvasProps {
  const { document, compiled } = input;
  const size = outputSize(document.art);
  const full = document.mode === 'full_frame';
  const region = full
    ? { x: 0, y: 0, w: size.width, h: size.height }
    : fractionToPx(document.region, size);
  const parts = composedCanvasParts(document, input.urls, size, input.engineAspectRatios ?? null);
  return {
    width: size.width,
    height: size.height,
    fps: SPOT_CANVAS_FPS,
    durationInFrames: durationFrames(compiled.totalMs),
    artSrc: input.urls.art,
    ...(parts?.highlightSrc ? { highlightSrc: parts.highlightSrc } : {}),
    clip: {
      src: input.urls.clip,
      region,
      placement: clipPlacement(region, input.window),
      featherPx: featherPx(size.width),
      feather: featherEdges(region, size),
      ...(parts?.clip ?? {}),
    },
    audioSrc: input.urls.audio,
    ...(parts ? { foreground: parts.foreground } : {}),
    layers: layersFor(input, size),
    highlights: highlightsOf(input, size, parts),
    background: document.finish.backgroundPreset,
    vignette: document.finish.vignette,
  };
}
