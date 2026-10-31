import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';

/** MP4 falso do clipe (provedor falso, custo zero): padrão de teste do ffmpeg, sem áudio. */
export async function mockClipBuffer(ffmpeg: FfmpegRunner, durationMs: number): Promise<Buffer> {
  const dir = await ffmpeg.createTempDir('spot-clip-mock-');
  const out = path.join(dir, 'clip.mp4');
  try {
    await ffmpeg.run(
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=320x280:rate=30',
        '-t',
        String(durationMs / 1000),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        out,
      ],
      { durationMs, timeoutMs: 120_000 },
    );
    return await fs.readFile(out);
  } finally {
    await ffmpeg.removeTempDir(dir);
  }
}

/** ffprobe do clipe em memória: tamanho e duração REAIS (nunca o que o pedido dizia). */
export async function probeClip(
  ffmpeg: FfmpegRunner,
  clip: Buffer,
): Promise<{
  widthPx: number | null;
  heightPx: number | null;
  durationMs: number | null;
  hasVideo: boolean;
}> {
  const dir = await ffmpeg.createTempDir('spot-clip-probe-');
  try {
    const file = path.join(dir, 'clip.mp4');
    await fs.writeFile(file, clip);
    const probe = await ffmpeg.probe(file);
    return {
      widthPx: probe.width,
      heightPx: probe.height,
      durationMs: probe.durationMs,
      hasVideo: probe.hasVideo,
    };
  } finally {
    await ffmpeg.removeTempDir(dir);
  }
}
