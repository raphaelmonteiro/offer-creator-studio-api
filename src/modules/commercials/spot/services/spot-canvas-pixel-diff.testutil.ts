import * as sharp from 'sharp';

const rgba = async (png: Buffer) =>
  (await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data;

/** Primeiro pixel diferente (`x,y`) e quantos diferem entre dois PNGs, ou `null` se são iguais. */
export async function pixelDiff(actual: Buffer, expected: Buffer): Promise<string | null> {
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
