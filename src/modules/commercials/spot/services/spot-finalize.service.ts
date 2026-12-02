import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs/promises';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import {
  buildFinalizeGraph,
  FinalizeGraphInput,
  FinalizeMeasurePass,
  LoudnessMeasurement,
  loudnessWithinTarget,
  MC_FINALIZE_LOUDNESS,
  parseEbur128Metadata,
  resolveLoudnormPlan,
} from '../../domain/mc-finalize-graph';
import { McProjectChannel } from '../../domain/mc-types';

/** WhatsApp acima de 16 MB: refaz com o bitrate reduzido (até 2 vezes), como o finalize de projeto. */
const WHATSAPP_RETRY_FACTORS = [0.8, 0.65];

export interface SpotFinalizeRequest {
  sourcePath: string;
  outputPath: string;
  channel: McProjectChannel | null;
  width: number;
  height: number;
  durationMs: number;
  /** Janelas de fala (ms) dos beats: base do ducking, que só existe com trilha (fora da fase 1). */
  onProgress?: (pct: number) => Promise<void> | void;
}

export interface SpotFinalizeResult {
  outputPath: string;
  sizeBytes: number;
  loudness: LoudnessMeasurement | null;
  loudnessWithinTarget: boolean;
}

/**
 * Finalize do spot (design D6): o processor do `finalize` é amarrado a `mc_projects`, então o spot
 * usa o GRAFO PURO (`buildFinalizeGraph`): loudnorm linear de 2 passes, perfil do canal
 * (Instagram/WhatsApp), sem legenda e sem trilha na fase 1.
 */
@Injectable()
export class SpotFinalizeService {
  private readonly logger = new Logger(SpotFinalizeService.name);

  constructor(private readonly ffmpeg: FfmpegRunner) {}

  async finalize(request: SpotFinalizeRequest): Promise<SpotFinalizeResult> {
    const input: FinalizeGraphInput = {
      sourcePath: request.sourcePath,
      output: request.outputPath,
      channel: request.channel,
      width: request.width,
      height: request.height,
      musicPath: null,
      speechWindows: [],
      captionCues: [],
      windowPx: null,
      loudness: { ...MC_FINALIZE_LOUDNESS },
      durationMs: request.durationMs,
      stillArtQuality: true,
    };
    const plan = buildFinalizeGraph(input);
    const resolved = await resolveLoudnormPlan(
      plan.measure,
      (pass) => this.measure(pass, request.durationMs),
      input.loudness,
    );
    const sizeBytes = await this.renderWithinChannelLimit(plan, resolved.loudnorm, request);
    const probe = await this.ffmpeg.probe(request.outputPath);
    if (!probe.hasVideo || !probe.hasAudio) {
      throw new TerminalProviderError('Entrega sem vídeo ou sem áudio', 'final_invalid');
    }
    const loudness = await this.measure(plan.verify, request.durationMs);
    const within = loudness ? loudnessWithinTarget(loudness, input.loudness) : false;
    if (!within) this.logger.warn(`loudness da entrega fora do alvo ${JSON.stringify(loudness)}`);
    return { outputPath: request.outputPath, sizeBytes, loudness, loudnessWithinTarget: within };
  }

  private async renderWithinChannelLimit(
    plan: ReturnType<typeof buildFinalizeGraph>,
    loudnorm: Parameters<ReturnType<typeof buildFinalizeGraph>['render']>[0],
    request: SpotFinalizeRequest,
  ): Promise<number> {
    let render = plan.render(loudnorm);
    for (let attempt = 0; ; attempt += 1) {
      await this.ffmpeg.run(render.args, {
        durationMs: request.durationMs,
        timeoutMs: 300_000,
        onProgress: async (pct) => {
          await request.onProgress?.(pct);
        },
      });
      const size = (await fs.stat(request.outputPath)).size;
      const maxBytes = render.profile.maxBytes;
      if (maxBytes == null || size <= maxBytes) return size;
      const factor = WHATSAPP_RETRY_FACTORS[attempt];
      if (factor == null) {
        throw new TerminalProviderError(
          `Entrega de ${size} bytes acima do teto de ${maxBytes} do canal`,
          'channel_size_exceeded',
        );
      }
      render = plan.render(loudnorm, { bitrateFactor: factor });
    }
  }

  private async measure(
    pass: FinalizeMeasurePass,
    durationMs: number,
  ): Promise<LoudnessMeasurement | null> {
    await this.ffmpeg.run(pass.args, { durationMs, timeoutMs: 120_000 });
    const text = await fs.readFile(pass.metadataPath, 'utf8').catch(() => '');
    return parseEbur128Metadata(text);
  }
}
