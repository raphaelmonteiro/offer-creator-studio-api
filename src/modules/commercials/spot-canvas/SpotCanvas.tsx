import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { clipBox, fitTextFontSize, highlightOpacity, PxRect } from './spot-canvas.geometry';
import { highlightsByLayer } from './spot-canvas.highlight-layer';
import { highlightSourceOf } from './spot-canvas.highlight-source';
import { liftEffect } from './spot-canvas.lift';
import type { SpotCanvasHighlight, SpotCanvasLayer, SpotCanvasProps } from './spot-canvas.props';

/** Fonte provisória do texto desenhado por código: a DejaVu Sans do contêiner (design D3). */
const FALLBACK_FONT = "'DejaVu Sans', sans-serif";

const rectStyle = (box: PxRect): React.CSSProperties => ({
  position: 'absolute',
  left: box.x,
  top: box.y,
  width: box.w,
  height: box.h,
  overflow: 'hidden',
});

/** Rampas lineares nas bordas internas; a interseção das máscaras dá o feather nos cantos. */
function featherMask(clip: NonNullable<SpotCanvasProps['clip']>): React.CSSProperties {
  const f = clip.featherPx;
  const ramp = (dir: string) => `linear-gradient(to ${dir}, transparent 0, #000 ${f}px)`;
  const layers = ['linear-gradient(#000, #000)'];
  if (clip.feather.left) layers.push(ramp('right'));
  if (clip.feather.top) layers.push(ramp('bottom'));
  if (clip.feather.right) layers.push(ramp('left'));
  if (clip.feather.bottom) layers.push(ramp('top'));
  const image = layers.join(', ');
  return {
    maskImage: image,
    maskComposite: 'intersect',
    WebkitMaskImage: image,
    WebkitMaskComposite: 'source-in',
  } as React.CSSProperties;
}

/** Clipe do personagem recortado à região, com feather só nas bordas que não são do quadro. */
const ClipLayer: React.FC<{ clip: NonNullable<SpotCanvasProps['clip']> }> = ({ clip }) => {
  const { region, placement } = clip;
  return (
    <div style={{ ...rectStyle(region), ...featherMask(clip) }}>
      <OffthreadVideo
        src={clip.src}
        muted
        style={{
          position: 'absolute',
          left: placement.x - region.x,
          top: placement.y - region.y,
          width: placement.w,
          height: placement.h,
          objectFit: 'cover',
        }}
      />
    </div>
  );
};

/**
 * Personagem com alfa do modo "Compor a peça" (change 61, D-18): sem feather e sem o corte "cover", contido em
 * `clip.box` (que pode passar das bordas do quadro: a parte de fora não aparece) e ancorado na base e no centro.
 */
const CharacterLayer: React.FC<{ clip: NonNullable<SpotCanvasProps['clip']> }> = ({ clip }) => (
  <div style={rectStyle(clipBox(clip))}>
    <OffthreadVideo
      src={clip.src}
      muted
      transparent
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'contain',
        objectPosition: 'center bottom',
      }}
    />
  </div>
);

/** Plano da frente (D-10): imagem estática com alfa do tamanho do quadro, por cima do clipe. */
const ForegroundLayer: React.FC<{ src: string; size: PxRect }> = ({ src, size }) => (
  <Img src={src} style={{ position: 'absolute', left: 0, top: 0, width: size.w, height: size.h }} />
);

/** Recorte PIXEL-EXATO da arte original (nunca passa pelo motor de vídeo). */
const ArtPixels: React.FC<{ layer: SpotCanvasLayer; artSrc: string; size: PxRect }> = ({
  layer,
  artSrc,
  size,
}) => (
  <div style={rectStyle(layer.box)}>
    <Img
      src={artSrc}
      style={{
        position: 'absolute',
        left: -layer.box.x,
        top: -layer.box.y,
        width: size.w,
        height: size.h,
      }}
    />
  </div>
);

/** Texto desenhado por código sobre um retângulo de fundo (preço/nome novo, D3). */
const TextLayer: React.FC<{ layer: SpotCanvasLayer }> = ({ layer }) => {
  const style = layer.text?.style;
  const value = layer.text?.value ?? '';
  const fontSize = fitTextFontSize(layer.box, value, style?.weight ?? 700);
  return (
    <div
      style={{
        ...rectStyle(layer.box),
        background: style?.bgHex ?? '#ffffff',
        color: style?.colorHex ?? '#000000',
        fontFamily: style?.fontFamily ? `'${style.fontFamily}', ${FALLBACK_FONT}` : FALLBACK_FONT,
        fontWeight: style?.weight ?? 700,
        fontSize,
        lineHeight: `${layer.box.h}px`,
        textAlign: style?.align ?? 'center',
        whiteSpace: 'nowrap',
      }}
    >
      {value}
    </div>
  );
};

const CoverageLayer: React.FC<{ layer: SpotCanvasLayer; artSrc: string; size: PxRect }> = (p) => {
  if (p.layer.source === 'text') return <TextLayer layer={p.layer} />;
  if (p.layer.source === 'image' && p.layer.imageSrc) {
    return (
      <div style={rectStyle(p.layer.box)}>
        <Img
          src={p.layer.imageSrc}
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      </div>
    );
  }
  return <ArtPixels {...p} />;
};

/** Moldura do destaque do beat, por dentro da caixa (como o `drawbox` do E5-lite). */
const Highlight: React.FC<{ highlight: SpotCanvasHighlight; frame: number }> = ({
  highlight,
  frame,
}) => {
  const opacity = highlightOpacity(frame, highlight.fromFrame, highlight.toFrame);
  if (opacity <= 0) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: highlight.box.x,
        top: highlight.box.y,
        width: highlight.box.w,
        height: highlight.box.h,
        boxSizing: 'border-box',
        border: `${highlight.thickness}px solid ${highlight.color}`,
        opacity,
      }}
    />
  );
};

/**
 * Destaque `lift` do beat: o recorte da caixa, lido de `highlightSrc ?? artSrc`, cresce pelo centro
 * com sombra, com a curva da moldura. A imagem é a `Img` do Remotion (o render espera o carregamento).
 */
const LiftHighlight: React.FC<{
  highlight: SpotCanvasHighlight;
  frame: number;
  src: string;
  size: PxRect;
}> = ({ highlight, frame, src, size }) => {
  const t = highlightOpacity(frame, highlight.fromFrame, highlight.toFrame);
  if (t <= 0) return null;
  return (
    <div style={{ ...rectStyle(highlight.box), ...liftEffect(t) }}>
      <Img
        src={src}
        style={{
          position: 'absolute',
          left: -highlight.box.x,
          top: -highlight.box.y,
          width: size.w,
          height: size.h,
        }}
      />
    </div>
  );
};

/** Um destaque do beat no estilo dele: `lift` (recorte que cresce, lido de `highlightSrc ?? artSrc`) ou a moldura. */
const HighlightOf: React.FC<{
  highlight: SpotCanvasHighlight;
  props: SpotCanvasProps;
  frame: number;
}> = ({ highlight, props, frame }) =>
  highlight.style === 'lift' ? (
    <LiftHighlight
      highlight={highlight}
      frame={frame}
      src={highlightSourceOf(props)}
      size={{ x: 0, y: 0, w: props.width, h: props.height }}
    />
  ) : (
    <Highlight highlight={highlight} frame={frame} />
  );

/** Único preset de fundo (arte do Chroma): um brilho suave que cruza o quadro a cada 4 s. */
const ChromaSheen: React.FC<{ frame: number; fps: number }> = ({ frame, fps }) => {
  const phase = (frame % (fps * 4)) / (fps * 4);
  return (
    <AbsoluteFill
      style={{
        background:
          'linear-gradient(105deg, transparent 42%, rgba(255,255,255,0.10) 50%, transparent 58%)',
        transform: `translateX(${(phase * 2 - 1) * 100}%)`,
      }}
    />
  );
};

/**
 * Composição do spot (design 10.7): camada 0 = arte intocada a 1:1; camada 1 = clipe recortado à
 * região com feather (ou o personagem com alfa em `clip.box`), depois o plano da frente (`foreground`, 61);
 * por cima, blocos cobertos (pixel-exato ou redesenhados por código) e o
 * destaque do beat (o de `layer: 'under_clip'` sai antes do clipe, D-24). Áudio = a linha do tempo mestre emendada. PNG enviado: sem efeito algum.
 */
export const SpotCanvas: React.FC<SpotCanvasProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const size: PxRect = { x: 0, y: 0, w: props.width, h: props.height };
  const { under, over } = highlightsByLayer(props.highlights);
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <Img
        src={props.artSrc}
        style={{ position: 'absolute', left: 0, top: 0, width: props.width, height: props.height }}
      />
      {props.background === 'chroma_default' ? <ChromaSheen frame={frame} fps={fps} /> : null}
      {under.map((h) => (
        <HighlightOf key={h.id} highlight={h} props={props} frame={frame} />
      ))}
      {props.clip ? (
        props.clip.alpha ? (
          <CharacterLayer clip={props.clip} />
        ) : (
          <ClipLayer clip={props.clip} />
        )
      ) : null}
      {props.foreground ? <ForegroundLayer src={props.foreground.src} size={size} /> : null}
      {props.layers.map((layer) => (
        <CoverageLayer key={layer.id} layer={layer} artSrc={props.artSrc} size={size} />
      ))}
      {over.map((h) => (
        <HighlightOf key={h.id} highlight={h} props={props} frame={frame} />
      ))}
      {props.vignette ? (
        <AbsoluteFill
          style={{
            background:
              'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.35) 100%)',
          }}
        />
      ) : null}
      <Audio src={props.audioSrc} />
    </AbsoluteFill>
  );
};
