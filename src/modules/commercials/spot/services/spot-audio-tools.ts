import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { MC_TALK_GAP_MS } from '../../domain/mc-talk-conform-graph';
import { buildChunkSpliceArgs } from '../../domain/mc-talk-chunk-ffmpeg';
import { ChunkSplicePlan, ChunkSpliceSegment } from '../../domain/mc-talk-chunks';

/** Duração MEDIDA (ffprobe) de um áudio em memória; `null` quando o probe falha. */
export async function measureAudioMs(ffmpeg: FfmpegRunner, audio: Buffer): Promise<number | null> {
  const dir = await ffmpeg.createTempDir('spot-probe-');
  try {
    const file = path.join(dir, 'audio.mp3');
    await fs.writeFile(file, audio);
    return (await ffmpeg.probe(file)).durationMs ?? null;
  } catch {
    return null;
  } finally {
    await ffmpeg.removeTempDir(dir);
  }
}

/** Plano da emenda: cada beat com a duração MEDIDA, 200 ms de silêncio entre eles, sem enchimento. */
export function buildSpotSplicePlan(
  beats: Array<{ beatId: string; durationMs: number }>,
  gapMs: number = MC_TALK_GAP_MS,
): ChunkSplicePlan {
  const segments: ChunkSpliceSegment[] = [];
  let cursor = 0;
  beats.forEach((beat, i) => {
    if (i > 0) {
      segments.push({ kind: 'silence', reason: 'gap', startMs: cursor, durationMs: gapMs });
      cursor += gapMs;
    }
    segments.push({
      kind: 'speech',
      sceneId: beat.beatId,
      startMs: cursor,
      durationMs: beat.durationMs,
    });
    cursor += beat.durationMs;
  });
  return { segments, totalMs: cursor, padMs: 0, passthrough: false };
}

/**
 * Emenda dos TTS dos beats num só MP3 CBR 128 kbps (linha do tempo mestre do spot): cada beat
 * ajustado à duração medida, silêncios exatos entre eles, SEM `atempo` (nunca acelera a fala).
 * Devolve o buffer e a duração medida do arquivo emendado.
 */
export async function spliceBeatAudio(
  ffmpeg: FfmpegRunner,
  beats: Array<{ beatId: string; durationMs: number; audio: Buffer }>,
): Promise<{ buffer: Buffer; durationMs: number }> {
  const plan = buildSpotSplicePlan(beats);
  const dir = await ffmpeg.createTempDir('spot-splice-');
  try {
    const inputs: string[] = [];
    for (const [i, beat] of beats.entries()) {
      const file = path.join(dir, `tts-${i}.mp3`);
      await fs.writeFile(file, beat.audio);
      inputs.push(file);
    }
    const output = path.join(dir, 'spot-audio.mp3');
    await ffmpeg.run(
      buildChunkSpliceArgs({ inputs, plan, output, format: 'mp3', withPad: false }),
      {
        durationMs: plan.totalMs,
        timeoutMs: 120_000,
      },
    );
    const probe = await ffmpeg.probe(output).catch(() => null);
    return { buffer: await fs.readFile(output), durationMs: probe?.durationMs ?? plan.totalMs };
  } finally {
    await ffmpeg.removeTempDir(dir);
  }
}
