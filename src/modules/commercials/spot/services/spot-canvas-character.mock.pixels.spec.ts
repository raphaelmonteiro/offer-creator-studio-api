import * as path from 'path';
import {
  ffmpeg,
  FFMPEG_FIXTURES_ENABLED,
  rgbFrameAt,
} from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { buildSpotMockArgs } from '../domain/spot-canvas-mock-graph';
import { changedBox } from './spot-canvas-changed-box.testutil';
import { CharacterScene, openCharacterScene, SCENE } from './spot-canvas-character-scene.testutil';
import { expectBoxNear, expectNear } from './spot-canvas-frame-expect.testutil';
import { RawFrame, rawFrameOf, rgbAt } from './spot-canvas-raw-frame.testutil';
import { openSpotCanvasStills, SpotCanvasStills } from './spot-canvas-stills.testutil';

/**
 * Render mock com a mesma geometria do Remotion (change 61, task 1.12, D-10 e D-18), com ffmpeg real: o personagem
 * com alfa cai na mesma caixa do `renderStill` (a no máximo 1 px por lado) e o plano da frente fica por cima dele.
 * Pulada sem `SPOT_CANVAS_PIXEL_BROWSER` e `MC_TEST_FFMPEG=1` (o host não tem navegador nem ffmpeg).
 */
const BROWSER = process.env.SPOT_CANVAS_PIXEL_BROWSER;

(BROWSER && FFMPEG_FIXTURES_ENABLED ? describe : describe.skip)(
  'SpotCanvas no mock: a mesma geometria do Remotion',
  () => {
    let scene: CharacterScene;
    let stills: SpotCanvasStills;
    const withFront = () => scene.characterProps({ foreground: { src: scene.url('front.png') } });

    async function mockFrame(props: SpotCanvasProps): Promise<RawFrame> {
      const out = path.join(scene.dir, `mock-${Date.now()}.mp4`);
      await ffmpeg(buildSpotMockArgs(props, scene.files, out).args);
      const { width, height } = scene.art;
      const data = await rgbFrameAt(out, SCENE.probeFrame / 30, width, height);
      return { data, width, height };
    }
    const remotionFrame = async (props: SpotCanvasProps) =>
      rawFrameOf(await stills.render(props, SCENE.probeFrame));

    beforeAll(async () => {
      scene = await openCharacterScene();
      stills = openSpotCanvasStills({ ...process.env, MC_RENDER_BROWSER: BROWSER });
    }, 180_000);

    afterAll(async () => {
      await stills?.close();
      await scene?.close();
    });

    it('a figura cai na mesma caixa do Remotion, a 1 px por lado, e a arte fica onde o alfa é zero', async () => {
      const fromMock = await mockFrame(scene.characterProps());
      expectBoxNear(changedBox(fromMock, scene.art), SCENE.expected);
      const fromRemotion = changedBox(await remotionFrame(scene.characterProps()), scene.art);
      expectBoxNear(changedBox(fromMock, scene.art), fromRemotion as PxRect);
      expect(rgbAt(fromMock, 120, 400)).toEqual(rgbAt(scene.art, 120, 400));
    }, 120_000);

    it('plano da frente: a faixa azul cobre a base do personagem, como no Remotion', async () => {
      const frame = await mockFrame(withFront());
      expectNear(rgbAt(frame, 200, 350), [0, 0, 255]);
      expectNear(rgbAt(frame, 200, 280), [255, 0, 0]);
      expect(rgbAt(frame, 10, 10)).toEqual(rgbAt(scene.art, 10, 10));
    }, 120_000);
  },
);
