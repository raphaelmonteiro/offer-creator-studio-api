import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../shared/ffmpeg/ffmpeg-runner';

/**
 * mp3 de "fala" mock via ffmpeg — provider mock, custo zero. Tom baixo em vez
 * de silêncio absoluto: o loudnorm da montagem produz ganho NaN sobre
 * silêncio digital puro e derruba o encoder AAC ("Input contains NaN/Inf").
 * Compartilhado pelo TTS do projeto e pelo TTS do spot.
 */
export async function mockSilentMp3(ffmpeg: FfmpegRunner, durationS: number): Promise<Buffer> {
  const dir = await ffmpeg.createTempDir('mc-tts-mock-');
  const out = path.join(dir, 'silence.mp3');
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
        'sine=frequency=440:sample_rate=44100',
        '-af',
        'volume=0.05',
        '-t',
        String(durationS),
        '-codec:a',
        'libmp3lame',
        '-q:a',
        '9',
        out,
      ],
      { durationMs: durationS * 1000, timeoutMs: 60_000 },
    );
    return await fs.readFile(out);
  } finally {
    await ffmpeg.removeTempDir(dir);
  }
}
