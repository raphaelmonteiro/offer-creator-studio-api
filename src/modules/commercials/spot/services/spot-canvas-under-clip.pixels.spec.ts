import { FFMPEG_FIXTURES_ENABLED } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import { SpotCanvasHighlight, SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { CharacterScene, openCharacterScene } from './spot-canvas-character-scene.testutil';
import { expectNear } from './spot-canvas-frame-expect.testutil';
import { rawFrameOf, rgbAt } from './spot-canvas-raw-frame.testutil';
import { openSpotCanvasStills, SpotCanvasStills } from './spot-canvas-stills.testutil';

/**
 * A camada do destaque no `SpotCanvas` do Remotion (change 62, task 1.9, D-24 e C-14), com `renderStill`, o personagem com
 * alfa e ffmpeg real. O destaque `lift` lê a faixa azul do plano da frente (`highlightSrc`) numa caixa que cai sobre a
 * figura vermelha: com `under_clip` o personagem fica por cima do destaque e não perde nenhum pixel; com `over_clip` (ou sem
 * o campo) o destaque cobre a figura. Usa o `OffthreadVideo`, cujo compositor cai com SIGSEGV no container Alpine deste
 * Linux (PV-11 da 61): só roda com `SPOT_CANVAS_PIXEL_VIDEO=1`, `SPOT_CANVAS_PIXEL_BROWSER` e `MC_TEST_FFMPEG=1`, numa
 * máquina em que o compositor funcione (host glibc ou a imagem de apoio).
 */
const BROWSER = process.env.SPOT_CANVAS_PIXEL_BROWSER;
const VIDEO = process.env.SPOT_CANVAS_PIXEL_VIDEO === '1';

/** Frame no meio da janela: o destaque está no pleno. */
const MID_FRAME = 30;
/** Dentro da figura (x 150 a 270, y 260 a 450 no quadro) e dentro da caixa do destaque. */
const FIGURE_PIXEL = { x: 200, y: 320 };

(BROWSER && VIDEO && FFMPEG_FIXTURES_ENABLED ? describe : describe.skip)(
  'SpotCanvas no Remotion: camada do destaque (under_clip e over_clip)',
  () => {
    let scene: CharacterScene;
    let stills: SpotCanvasStills;

    beforeAll(async () => {
      scene = await openCharacterScene();
      stills = openSpotCanvasStills({ ...process.env, MC_RENDER_BROWSER: BROWSER });
    }, 180_000);

    afterAll(async () => {
      await stills?.close();
      await scene?.close();
    });

    const propsWith = (layer?: SpotCanvasHighlight['layer']): SpotCanvasProps =>
      scene.characterProps({
        highlightSrc: scene.url('front.png'),
        highlights: [
          {
            id: 'card#0',
            box: { x: 150, y: 300, w: 120, h: 100 },
            fromFrame: 0,
            toFrame: 60,
            color: '#FF00FF',
            thickness: 4,
            style: 'lift',
            ...(layer ? { layer } : {}),
          },
        ],
      });

    const pixelOf = async (layer?: SpotCanvasHighlight['layer']) => {
      const frame = await rawFrameOf(await stills.render(propsWith(layer), MID_FRAME));
      return rgbAt(frame, FIGURE_PIXEL.x, FIGURE_PIXEL.y);
    };

    it('under_clip: o personagem fica por cima do destaque, o pixel da figura segue vermelho', async () => {
      expectNear(await pixelOf('under_clip'), [255, 0, 0]);
    }, 120_000);

    it('over_clip: o destaque cobre a figura (o pixel é o azul do destaque)', async () => {
      expectNear(await pixelOf('over_clip'), [0, 0, 255]);
    }, 120_000);

    it('sem o campo layer: igual ao over_clip, a ordem de hoje', async () => {
      expect(await pixelOf()).toEqual(await pixelOf('over_clip'));
    }, 120_000);
  },
);
