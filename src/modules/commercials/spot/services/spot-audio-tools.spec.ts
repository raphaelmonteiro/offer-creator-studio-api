import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { buildSpotSplicePlan, spliceBeatAudio } from './spot-audio-tools';

describe('buildSpotSplicePlan', () => {
  it('beats com a duração medida e 200 ms de silêncio entre eles, sem enchimento', () => {
    const plan = buildSpotSplicePlan([
      { beatId: 'a', durationMs: 1000 },
      { beatId: 'b', durationMs: 2000 },
      { beatId: 'c', durationMs: 500 },
    ]);
    expect(plan.segments.map((s) => [s.kind, s.durationMs])).toEqual([
      ['speech', 1000],
      ['silence', 200],
      ['speech', 2000],
      ['silence', 200],
      ['speech', 500],
    ]);
    expect(plan.totalMs).toBe(3900);
    expect(plan.padMs).toBe(0);
  });
});

const REAL = process.env.MC_TEST_FFMPEG === '1';
const maybe = REAL ? describe : describe.skip;

maybe('spliceBeatAudio — ffmpeg real (MC_TEST_FFMPEG=1)', () => {
  const run = (args: string[]) =>
    new Promise<void>((resolve, reject) => {
      const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
      p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg ${c}`))));
    });

  it('emenda 2 falas de 1 s com 200 ms de silêncio: ~2,2 s medidos', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-splice-'));
    const file = path.join(dir, 't.mp3');
    await run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', file]);
    const audio = await fs.readFile(file);
    const ffmpeg = new FfmpegRunner({ get: (_k: string, d?: string) => d } as never);
    const result = await spliceBeatAudio(ffmpeg, [
      { beatId: 'a', durationMs: 1000, audio },
      { beatId: 'b', durationMs: 1000, audio },
    ]);
    expect(Math.abs(result.durationMs - 2200)).toBeLessThan(80);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
