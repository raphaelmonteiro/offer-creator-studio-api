import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';

const FIXTURES = path.join(__dirname, '__fixtures__', 'spot-canvas');

const rgba = async (png: Buffer) =>
  (await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data;

/** Primeiro pixel diferente (`x,y`) e quantos diferem, ou `null` se os dois PNGs são iguais. */
async function pixelDiff(actual: Buffer, expected: Buffer): Promise<string | null> {
  const [a, b] = await Promise.all([rgba(actual), rgba(expected)]);
  if (a.length !== b.length) return 'tamanhos diferentes';
  const width = (await sharp(actual).metadata()).width as number;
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
