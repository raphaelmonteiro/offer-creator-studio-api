import * as fs from 'fs/promises';
import * as path from 'path';
import { pixelDiff } from './spot-canvas-pixel-diff.testutil';

const FIXTURES = path.join(__dirname, '__fixtures__', 'spot-canvas');

/**
 * Confere o quadro com o PNG `<name>.png` de `__fixtures__/spot-canvas/`: devolve `null` se são
 * iguais pixel a pixel, ou o que difere. Com `SPOT_CANVAS_PIXEL_RECORD=1` grava o PNG e devolve `null`.
 */
export async function matchReferenceFrame(png: Buffer, name: string): Promise<string | null> {
  const file = path.join(FIXTURES, `${name}.png`);
  if (process.env.SPOT_CANVAS_PIXEL_RECORD === '1') {
    await fs.mkdir(FIXTURES, { recursive: true });
    await fs.writeFile(file, png);
    return null;
  }
  const diff = await pixelDiff(png, await fs.readFile(file));
  return diff ? `${name}: ${diff}` : null;
}
