import * as fs from 'fs/promises';
import * as path from 'path';
import { ffmpeg } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';

/** Um MP3 de 2 s (seno de 440 Hz) gerado com o ffmpeg real, o áudio do plano dos specs de ingest; `dir` guarda o arquivo. */
export async function sineAudio(dir: string): Promise<Buffer> {
  const mp3 = path.join(dir, 'a.mp3');
  await ffmpeg([
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    mp3,
  ]);
  return fs.readFile(mp3);
}
