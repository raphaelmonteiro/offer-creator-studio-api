import React from 'react';
import { Composition } from 'remotion';
import { SpotCanvas } from './SpotCanvas';
import { SPOT_CANVAS_FPS, SPOT_CANVAS_ID } from './spot-canvas.geometry';
import type { SpotCanvasProps } from './spot-canvas.props';

const DEFAULT_PROPS: SpotCanvasProps = {
  width: 1080,
  height: 1350,
  fps: SPOT_CANVAS_FPS,
  durationInFrames: SPOT_CANVAS_FPS,
  artSrc: '',
  clip: null,
  audioSrc: '',
  layers: [],
  highlights: [],
  background: 'none',
  vignette: false,
};

/** Registro da composição: dimensões e duração vêm das props (`calculateMetadata`). */
export const SpotRoot: React.FC = () => (
  <Composition
    id={SPOT_CANVAS_ID}
    component={SpotCanvas}
    width={DEFAULT_PROPS.width}
    height={DEFAULT_PROPS.height}
    fps={DEFAULT_PROPS.fps}
    durationInFrames={DEFAULT_PROPS.durationInFrames}
    defaultProps={DEFAULT_PROPS}
    calculateMetadata={({ props }) => ({
      width: props.width,
      height: props.height,
      fps: props.fps,
      durationInFrames: props.durationInFrames,
    })}
  />
);
