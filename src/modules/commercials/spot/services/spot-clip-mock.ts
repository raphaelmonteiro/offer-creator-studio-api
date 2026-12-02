import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import type { SpotEngineMockScenario } from './spot-engine-mock';

/**
 * MP4 falso do clipe (provedor falso, custo zero): fundo liso com um retângulo que se move no meio
 * do quadro (o personagem). No cenário `cropped` o retângulo sobe até o topo, o que o ingest
 * reprova como "personagem cortado" numa região que não encosta no topo da arte.
 */
export async function mockClipBuffer(
  ffmpeg: FfmpegRunner,
  durationMs: number,
  scenario: SpotEngineMockScenario = 'ok',
): Promise<Buffer> {
  const dir = await ffmpeg.createTempDir('spot-clip-mock-');
  const out = path.join(dir, 'clip.mp4');
  const top = scenario === 'cropped' ? 0 : 65;
  const graph = `[0:v][1:v]overlay=x='115+40*sin(t*3)':y=${top}:eval=frame:shortest=1,format=yuv420p`;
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
        'color=c=0x808080:size=320x280:rate=30',
        '-f',
        'lavfi',
        '-i',
        'color=c=white:size=90x150:rate=30',
        '-filter_complex',
        graph,
        '-t',
        String(durationMs / 1000),
        '-c:v',
        'libx264',
        out,
      ],
      { durationMs, timeoutMs: 120_000 },
    );
    return await fs.readFile(out);
  } finally {
    await ffmpeg.removeTempDir(dir);
  }
}
