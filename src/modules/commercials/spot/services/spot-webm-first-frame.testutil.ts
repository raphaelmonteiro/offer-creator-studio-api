import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { ffmpeg } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';

/** O primeiro quadro do WebM decodificado com o decodificador VP9 (o que lê o alfa), em RGBA; `dir` guarda os arquivos de passagem. */
export async function webmFirstFrame(
  dir: string,
  webm: Buffer,
): Promise<{ data: Buffer; width: number; height: number }> {
  const file = path.join(dir, `decoded-${Date.now()}.webm`);
  await fs.writeFile(file, webm);
  const png = `${file}.png`;
  await ffmpeg([
    '-y',
    '-loglevel',
    'error',
    '-c:v',
    'libvpx-vp9',
    '-i',
    file,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgba',
    png,
  ]);
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
