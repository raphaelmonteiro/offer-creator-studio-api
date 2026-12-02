import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { GrayImage } from '../domain/spot-window';

/** Lado maior das miniaturas de alinhamento e enquadramento (design 10.6: 128 px). */
export const SPOT_THUMB_PX = 128;

/** Miniatura (em px) com a MESMA razão da entrada enviada; lados pares não são exigidos aqui. */
export function thumbSize(width: number, height: number): { width: number; height: number } {
  const scale = SPOT_THUMB_PX / Math.max(width, height);
  return {
    width: Math.max(8, Math.round(width * scale)),
    height: Math.max(8, Math.round(height * scale)),
  };
}

/**
 * `count` quadros em tons de cinza, espaçados no clipe, já no tamanho `size` (o quadro é
 * reamostrado à razão da entrada, sem barras). `count = 1` devolve o 1º quadro.
 */
export async function extractGrayFrames(
  ffmpeg: FfmpegRunner,
  req: { file: string; size: { width: number; height: number }; count: number; durationMs: number },
): Promise<GrayImage[]> {
  const { file, size, count, durationMs } = req;
  const out = path.join(path.dirname(file), `gray-${count}-${Date.now()}.raw`);
  const spacing = count > 1 ? `fps=${(count / Math.max(0.2, durationMs / 1000)).toFixed(4)},` : '';
  await ffmpeg.run(
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      file,
      '-vf',
      `${spacing}scale=${size.width}:${size.height}:flags=area,format=gray`,
      '-frames:v',
      String(count),
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      out,
    ],
    { durationMs: Math.min(durationMs, 5_000), timeoutMs: 60_000 },
  );
  const raw = await fs.readFile(out);
  const frameBytes = size.width * size.height;
  const frames: GrayImage[] = [];
  for (let offset = 0; offset + frameBytes <= raw.length; offset += frameBytes) {
    frames.push({
      data: new Uint8Array(raw.subarray(offset, offset + frameBytes)),
      width: size.width,
      height: size.height,
    });
  }
  return frames;
}

/** Quadros PNG (início, meio, fim) para a inspeção de visão, no máximo 512 px de largura. */
export async function extractInspectionFrames(
  ffmpeg: FfmpegRunner,
  file: string,
  durationMs: number,
): Promise<Buffer[]> {
  const dir = path.dirname(file);
  const frames: Buffer[] = [];
  for (const [i, at] of [0.05, 0.5, 0.95].entries()) {
    const out = path.join(dir, `inspect-${i}.png`);
    await ffmpeg.run(
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        ((durationMs * at) / 1000).toFixed(3),
        '-i',
        file,
        '-frames:v',
        '1',
        '-vf',
        'scale=min(512\\,iw):-2',
        out,
      ],
      { durationMs: 2_000, timeoutMs: 60_000 },
    );
    frames.push(await fs.readFile(out));
  }
  return frames;
}
