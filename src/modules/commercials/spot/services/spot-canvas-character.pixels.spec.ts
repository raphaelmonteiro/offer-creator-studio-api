import * as fs from 'fs/promises';
import * as path from 'path';
import { FFMPEG_FIXTURES_ENABLED } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import { SpotCanvasProps, spotCanvasPropsIssues } from '../../spot-canvas/spot-canvas.props';
import { changedBox } from './spot-canvas-changed-box.testutil';
import { CharacterScene, openCharacterScene, SCENE } from './spot-canvas-character-scene.testutil';
import { expectBoxNear, expectNear } from './spot-canvas-frame-expect.testutil';
import { mockFrameOf } from './spot-canvas-mock-frame.testutil';
import { pixelDiff } from './spot-canvas-pixel-diff.testutil';
import { rawFrameOf, rgbAt } from './spot-canvas-raw-frame.testutil';
import { openSpotCanvasStills, SpotCanvasStills } from './spot-canvas-stills.testutil';

/**
 * Personagem com alfa no `SpotCanvas` do Remotion (change 61, task 1.11, D-18): a caixa passando da borda de baixo, o
 * clipe de hoje (sem `alpha` nem `box`) igual pixel a pixel aos PNGs gravados do commit pai
 * (`SPOT_CANVAS_PIXEL_RECORD=1` grava no lugar de comparar). Roda no render do container com ffmpeg real; pulada sem
 * `SPOT_CANVAS_PIXEL_BROWSER` e `MC_TEST_FFMPEG=1` (o host não tem navegador nem ffmpeg).
 */
const BROWSER = process.env.SPOT_CANVAS_PIXEL_BROWSER;
const RECORD = process.env.SPOT_CANVAS_PIXEL_RECORD === '1';
const FIXTURES = path.join(__dirname, '__fixtures__', 'spot-canvas');

/** O compositor do Remotion (`OffthreadVideo`) cai com SIGSEGV no container deste Linux; os casos com vídeo só rodam com isto. */
const VIDEO = process.env.SPOT_CANVAS_PIXEL_VIDEO === '1';
const itVideo = VIDEO ? it : it.skip;

(BROWSER && FFMPEG_FIXTURES_ENABLED ? describe : describe.skip)(
  'SpotCanvas no Remotion: plano da frente sobre a arte (sem vídeo)',
  () => {
    let scene: CharacterScene;
    let stills: SpotCanvasStills;
    const frameOf = async (props: SpotCanvasProps, n = SCENE.probeFrame) =>
      rawFrameOf(await stills.render(props, n));

    beforeAll(async () => {
      scene = await openCharacterScene();
      stills = openSpotCanvasStills({ ...process.env, MC_RENDER_BROWSER: BROWSER });
      await fs.mkdir(FIXTURES, { recursive: true });
    }, 180_000);

    afterAll(async () => {
      await stills?.close();
      await scene?.close();
    });

    const front = () => ({ foreground: { src: scene.url('front.png') } });

    it('plano da frente sobre a arte (sem clipe): a faixa azul cobre a base e o resto é a arte', async () => {
      const frame = await frameOf({ ...scene.baseProps, ...front() });
      expectNear(rgbAt(frame, 200, 350), [0, 0, 255]);
      expect(rgbAt(frame, 200, 280)).toEqual(rgbAt(scene.art, 200, 280));
      expect(rgbAt(frame, 10, 10)).toEqual(rgbAt(scene.art, 10, 10));
    }, 120_000);

    it('sem plano da frente (null) o quadro é o mesmo de sem o campo', async () => {
      const withNull = await stills.render(
        { ...scene.baseProps, foreground: null },
        SCENE.probeFrame,
      );
      const without = await stills.render(scene.baseProps, SCENE.probeFrame);
      expect(await pixelDiff(withNull, without)).toBeNull();
    }, 120_000);

    itVideo(
      'personagem saindo da borda: só a parte de dentro aparece e a arte fica onde o alfa é zero',
      async () => {
        const props = scene.characterProps();
        expect(spotCanvasPropsIssues(props)).toEqual([]);
        const frame = await frameOf(props);
        expectBoxNear(changedBox(frame, scene.art), SCENE.expected);
        expectNear(rgbAt(frame, 200, 300), [255, 0, 0]);
        expect(rgbAt(frame, 120, 400)).toEqual(rgbAt(scene.art, 120, 400)); // dentro da caixa, alfa 0
        expect(rgbAt(frame, 10, 10)).toEqual(rgbAt(scene.art, 10, 10)); // fora da caixa
      },
      120_000,
    );

    itVideo(
      'plano da frente com o personagem: a faixa azul fica por cima da base dele e a arte por baixo',
      async () => {
        const frame = await frameOf(scene.characterProps(front()));
        expectNear(rgbAt(frame, 200, 350), [0, 0, 255]); // sem o plano da frente seria o vermelho da figura
        expectNear(rgbAt(frame, 200, 280), [255, 0, 0]); // acima da faixa, a figura
        expect(rgbAt(frame, 10, 10)).toEqual(rgbAt(scene.art, 10, 10));
      },
      120_000,
    );

    itVideo(
      'mock com a mesma geometria: a figura cai na mesma caixa do Remotion, a 1 px por lado',
      async () => {
        const fromMock = await mockFrameOf(scene, scene.characterProps());
        const fromRemotion = changedBox(await frameOf(scene.characterProps()), scene.art);
        expectBoxNear(changedBox(fromMock, scene.art), fromRemotion as PxRect);
      },
      120_000,
    );

    itVideo.each([
      ['region', { x: 0, y: 0, w: 170, h: 153 }, undefined],
      ['window', { x: 0, y: 0, w: 170, h: 153 }, { x: 4, y: -2, w: 180, h: 160 }],
    ])(
      'clipe de hoje (%s, sem alpha nem box): quadros iguais aos gravados do commit pai',
      async (name, region, placement) => {
        const props: SpotCanvasProps = {
          ...scene.baseProps,
          clip: {
            src: scene.url('flat.mp4'),
            region,
            placement: placement ?? region,
            featherPx: 8,
            feather: { left: false, top: false, right: true, bottom: true },
          },
        };
        const diffs: string[] = [];
        for (const frame of [10, 40]) {
          const png = await stills.render(props, frame);
          const file = path.join(FIXTURES, `clip-${name}-f${frame}.png`);
          if (RECORD) await fs.writeFile(file, png);
          else {
            const diff = await pixelDiff(png, await fs.readFile(file));
            if (diff) diffs.push(`${name} quadro ${frame}: ${diff}`);
          }
        }
        expect(diffs).toEqual([]);
      },
      120_000,
    );
  },
);
