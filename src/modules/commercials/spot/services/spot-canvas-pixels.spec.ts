import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { startAssetServer, TestAssetServer } from './spot-canvas-assets.testutil';
import { PIXEL_FRAMES, PixelMode, spotCanvasPixelProps } from './spot-canvas-pixel-props.testutil';
import { openSpotCanvasStills, SpotCanvasStills } from './spot-canvas-stills.testutil';
import { testArtPng } from './spot-canvas-test-art.testutil';

/**
 * D-24 da 60: quadros do `SpotCanvas` dos modos de hoje (arte enviada, peça montada e arte do
 * Chroma), antes, durante e depois da janela do destaque, iguais pixel a pixel aos PNGs gravados do
 * commit pai. Roda no render Remotion do container do backend (Chromium do `Dockerfile`): sem
 * `SPOT_CANVAS_PIXEL_BROWSER` (o gate no host não tem o navegador) a suíte é pulada. Com
 * `SPOT_CANVAS_PIXEL_RECORD=1` os PNGs são gravados em vez de comparados.
 */
const BROWSER = process.env.SPOT_CANVAS_PIXEL_BROWSER;
const RECORD = process.env.SPOT_CANVAS_PIXEL_RECORD === '1';
const FIXTURES = path.join(__dirname, '__fixtures__', 'spot-canvas');

const rgba = async (png: Buffer) =>
  (await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data;

/** Primeiro pixel diferente (`x,y`) e quantos diferem, ou `null` se os dois PNGs são iguais. */
async function pixelDiff(actual: Buffer, expected: Buffer): Promise<string | null> {
  const [a, b] = await Promise.all([rgba(actual), rgba(expected)]);
  const width = (await sharp(actual).metadata()).width as number;
  if (a.length !== b.length) return 'tamanhos diferentes';
  let count = 0;
  let first = -1;
  for (let i = 0; i < a.length; i += 4) {
    if (a.compare(b, i, i + 4, i, i + 4) !== 0) {
      count += 1;
      if (first < 0) first = i / 4;
    }
  }
  return count === 0
    ? null
    : `${count} pixels diferentes, o primeiro em ${first % width},${Math.floor(first / width)}`;
}

(BROWSER ? describe : describe.skip)('SpotCanvas dos modos de hoje, pixel a pixel (D-24)', () => {
  let assets: TestAssetServer;
  let stills: SpotCanvasStills;

  beforeAll(async () => {
    assets = await startAssetServer({
      'art.png': await testArtPng('art'),
      'layer.png': await testArtPng('layer'),
    });
    stills = openSpotCanvasStills({ ...process.env, MC_RENDER_BROWSER: BROWSER });
    await fs.mkdir(FIXTURES, { recursive: true });
  }, 180_000);

  afterAll(async () => {
    await stills?.close();
    await assets?.close();
  });

  it.each<PixelMode>(['upload', 'generated', 'chroma'])(
    'modo %s: quadros antes, na entrada, no pleno e depois do destaque iguais ao commit pai',
    async (mode) => {
      const props = spotCanvasPixelProps(mode, {
        art: `${assets.baseUrl}/art.png`,
        audio: `${assets.baseUrl}/audio.wav`,
        layerImage: `${assets.baseUrl}/layer.png`,
      });
      const diffs: string[] = [];
      for (const frame of PIXEL_FRAMES) {
        const png = await stills.render(props, frame);
        const file = path.join(FIXTURES, `${mode}-f${frame}.png`);
        if (RECORD) await fs.writeFile(file, png);
        else {
          const diff = await pixelDiff(png, await fs.readFile(file));
          if (diff) diffs.push(`${mode} quadro ${frame}: ${diff}`);
        }
      }
      expect(diffs).toEqual([]);
    },
    120_000,
  );
});
