import { PIXEL_FRAMES, PixelMode, spotCanvasPixelProps } from './spot-canvas-pixel-props.testutil';
import { openPixelRig, PixelRig } from './spot-canvas-pixel-rig.testutil';
import { matchReferenceFrame } from './spot-canvas-reference-frame.testutil';

/**
 * D-24 da 60: quadros do `SpotCanvas` dos modos de hoje (arte enviada, peça montada e arte do
 * Chroma), antes, durante e depois da janela do destaque, iguais pixel a pixel aos PNGs gravados do
 * commit pai. Roda no render Remotion do container do backend (Chromium do `Dockerfile`): sem
 * `SPOT_CANVAS_PIXEL_BROWSER` (o gate no host não tem o navegador) a suíte é pulada. Com
 * `SPOT_CANVAS_PIXEL_RECORD=1` os PNGs são gravados em vez de comparados.
 */
const BROWSER = process.env.SPOT_CANVAS_PIXEL_BROWSER;

(BROWSER ? describe : describe.skip)('SpotCanvas dos modos de hoje, pixel a pixel (D-24)', () => {
  let rig: PixelRig;

  beforeAll(async () => {
    rig = await openPixelRig(BROWSER as string);
  }, 180_000);

  afterAll(async () => {
    await rig?.close();
  });

  it.each<PixelMode>(['upload', 'generated', 'chroma'])(
    'modo %s: quadros antes, na entrada, no pleno e depois do destaque iguais ao commit pai',
    async (mode) => {
      const props = spotCanvasPixelProps(mode, rig.urls);
      const diffs: Array<string | null> = [];
      for (const frame of PIXEL_FRAMES) {
        const png = await rig.stills.render(props, frame);
        diffs.push(await matchReferenceFrame(png, `${mode}-f${frame}`));
      }
      expect(diffs.filter(Boolean)).toEqual([]);
    },
    120_000,
  );
});
