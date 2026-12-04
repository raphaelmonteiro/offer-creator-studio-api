import * as path from 'path';
import { ffmpeg, rgbFrameAt } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import type { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { buildSpotMockArgs } from '../domain/spot-canvas-mock-graph';
import type { CharacterScene } from './spot-canvas-character-scene.testutil';
import { SCENE } from './spot-canvas-character-scene.testutil';
import type { RawFrame } from './spot-canvas-raw-frame.testutil';

/** O quadro `SCENE.probeFrame` do render mock (ffmpeg real) das props, sobre os arquivos da cena. */
export async function mockFrameOf(
  scene: CharacterScene,
  props: SpotCanvasProps,
): Promise<RawFrame> {
  const out = path.join(scene.dir, `mock-${Date.now()}.mp4`);
  await ffmpeg(buildSpotMockArgs(props, scene.files, out).args);
  const { width, height } = scene.art;
  return { data: await rgbFrameAt(out, SCENE.probeFrame / 30, width, height), width, height };
}
