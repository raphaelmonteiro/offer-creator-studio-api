import { spotCanvasPixelProps } from './spot-canvas-pixel-props.testutil';
import { openPixelRig, PixelRig } from './spot-canvas-pixel-rig.testutil';
import { matchReferenceFrame } from './spot-canvas-reference-frame.testutil';

/**
 * Destaque `lift` do `SpotCanvas` (60, D-19) no render Remotion do container, comparado aos PNGs
 * gravados para a validação (`__fixtures__/spot-canvas/lift-*.png`): um quadro na entrada (a
 * curva de hoje, 0,5) e um no pleno com os pixels de `artSrc`, e outro no pleno com `highlightSrc`
 * diferente de `artSrc`. Pulado sem `SPOT_CANVAS_PIXEL_BROWSER`; com `SPOT_CANVAS_PIXEL_RECORD=1`
 * grava (só estes PNGs: os dos modos de hoje são do `spot-canvas-pixels.spec.ts`).
 */
const BROWSER = process.env.SPOT_CANVAS_PIXEL_BROWSER;

(BROWSER ? describe : describe.skip)('destaque lift do SpotCanvas, pixel a pixel', () => {
  let rig: PixelRig;

  beforeAll(async () => {
    rig = await openPixelRig(BROWSER as string);
  }, 180_000);

  afterAll(async () => {
    await rig?.close();
  });

  const liftProps = (highlightSrc?: string) => {
    const props = spotCanvasPixelProps('upload', rig.urls);
    return {
      ...props,
      ...(highlightSrc ? { highlightSrc } : {}),
      highlights: props.highlights
        .filter((h) => h.id.startsWith('p1'))
        .map((h) => ({ ...h, style: 'lift' as const })),
    };
  };

  it('entrada (0,5) e pleno com os pixels de artSrc; pleno com os de highlightSrc', async () => {
    const entering = await rig.stills.render(liftProps(), 58);
    const full = await rig.stills.render(liftProps(), 80);
    const fromFlat = await rig.stills.render(liftProps(rig.urls.flat), 80);
    expect(full.equals(fromFlat)).toBe(false);
    expect(
      [
        await matchReferenceFrame(entering, 'lift-art-f58'),
        await matchReferenceFrame(full, 'lift-art-f80'),
        await matchReferenceFrame(fromFlat, 'lift-flat-f80'),
      ].filter(Boolean),
    ).toEqual([]);
  }, 120_000);
});
