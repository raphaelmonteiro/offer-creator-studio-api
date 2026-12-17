import { Injectable } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { FfmpegTimeoutError } from '../../../../shared/ffmpeg/ffmpeg-timeout.error';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';
import { McCutoutQualityService } from '../../services/mc-cutout-quality.service';
import { withCutoutVerdict } from '../domain/spot-clip-cutout-veto';
import type { CutoutVerdict } from '../domain/spot-clip-cutout-veto';
import type { SpotClipComposed } from '../domain/spot-clip-composed';
import { buildSpotMatteArgs, SPOT_MATTE_CLIP } from '../domain/spot-clip-matte-graph';
import type { FramingResult } from '../domain/spot-framing';
import type { IngestedClip } from './spot-ingest.service';

/** Prazo do passe do VP9 com alfa sobre o clipe inteiro: cabe nos 30 min do job, com folga para o resto do ingest. */
const MATTE_TIMEOUT_MS = 1_200_000;

/**
 * O clipe do modo "Compor a peça" depois do ingest (change 61, D-17): o matte da cor-chave (vídeo com alfa) e a
 * conferência de recorte de 8 quadros do clipe de entrada. Local e sem custo; os modos atuais passam por `deliver`
 * e saem como antes (MP4 conformado, sem matte e sem conferência).
 */
@Injectable()
export class SpotComposedClipService {
  constructor(
    private readonly ffmpeg: FfmpegRunner,
    private readonly quality: McCutoutQualityService,
  ) {}

  /**
   * O arquivo que fica e o que se mediu dele: sem `composed`, o clipe conformado (MP4); com `composed`, o WebM com alfa
   * do matte, e a tomada vetada (`CUTOUT_LEFTOVER`) se o recorte não passa na conferência de 8 quadros.
   */
  async deliver(args: {
    composed: Pick<SpotClipComposed, 'keyColor'> | undefined;
    candidateId: string;
    dir: string;
    conformed: { file: string; durationMs: number };
    measured: Record<string, unknown>;
    framing: FramingResult;
  }): Promise<Omit<IngestedClip, 'inspection'>> {
    const { composed, conformed, measured, framing } = args;
    if (!composed) {
      return {
        file: await fs.readFile(conformed.file),
        extension: 'mp4',
        mimeType: 'video/mp4',
        measured,
        framing,
      };
    }
    const matte = await this.matte({
      dir: args.dir,
      conformed: conformed.file,
      keyColor: composed.keyColor,
      durationMs: conformed.durationMs,
      sceneId: args.candidateId,
    });
    return {
      file: matte.file,
      ...SPOT_MATTE_CLIP,
      measured: { ...measured, alpha: true, keyColor: composed.keyColor },
      framing: withCutoutVerdict(framing, matte.verdict),
    };
  }

  /** `conformed` é o clipe conformado ao áudio (com a cor-chave de fundo); `dir` guarda o arquivo de saída e os quadros. */
  async matte(args: {
    dir: string;
    conformed: string;
    keyColor: McCutoutKeyColor;
    durationMs: number;
    sceneId: string;
  }): Promise<{ file: Buffer; verdict: CutoutVerdict }> {
    const { dir, conformed, keyColor, durationMs } = args;
    const output = path.join(dir, 'matte.webm');
    await this.encode(buildSpotMatteArgs({ input: conformed, output, keyColor }), durationMs);
    const report = await this.quality.verifyClips({
      clips: [{ sceneId: args.sceneId, idx: 0, path: conformed, durationMs }],
      keyColor,
      tempDir: dir,
    });
    return {
      file: await fs.readFile(output),
      verdict: { passed: report.passed, reasons: report.scenes.flatMap((scene) => scene.reasons) },
    };
  }

  /** Prazo estourado é terminal: a rodada fecha na hora, sem refazer o mesmo passe três vezes. */
  private async encode(args: string[], durationMs: number): Promise<void> {
    try {
      await this.ffmpeg.run(args, { durationMs, timeoutMs: MATTE_TIMEOUT_MS });
    } catch (err) {
      if (!(err instanceof FfmpegTimeoutError)) throw err;
      throw new TerminalProviderError(`Recorte do clipe: ${err.message}`, 'compile_failed');
    }
  }
}
