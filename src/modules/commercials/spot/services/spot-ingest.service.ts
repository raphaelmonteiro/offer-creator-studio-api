import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import {
  buildTalkConformArgs,
  conformedOutputIssue,
  MC_CLIP_TOO_SHORT_ERROR_CODE,
  MC_TALK_CONFORM_FPS,
  planTalkConform,
  TalkConformPlan,
} from '../../domain/mc-talk-conform-graph';
import { McStorageService } from '../../services/mc-storage.service';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { composedOpenEdges } from '../domain/spot-clip-composed';
import { FramingResult, judgeFraming, motionBox, regionFrameEdges } from '../domain/spot-framing';
import { estimateWindow, GrayImage, windowToPlacement } from '../domain/spot-window';
import { CandidateInspection } from '../domain/spot-inspection';
import { boxToPixels } from '../domain/spot-model-facing';
import { ClipContext } from './spot-clip-candidate.service';
import { extractGrayFrames, extractInspectionFrames, thumbSize } from './spot-clip-frames';
import { SpotInspectionService } from './spot-inspection.service';
import { SpotModelFacingService } from './spot-model-facing.service';
import { SpotCharacterCutoutService } from './spot-character-cutout.service';
import { SpotComposedClipService } from './spot-composed-clip.service';
import { SentReference, sentReferenceOf } from './spot-sent-reference';

/** Número de quadros da caixa do movimento (design 10.6 passo 4). */
const MOTION_FRAMES = 8;

export interface IngestedClip {
  /** Clipe conformado ao áudio do plano (vídeo H.264 + áudio emendado); no modo "Compor a peça", WebM com alfa. */
  file: Buffer;
  /** Extensão e tipo do arquivo: `mp4` nos modos atuais, `webm` com alfa no modo novo. */
  extension: 'mp4' | 'webm';
  mimeType: 'video/mp4' | 'video/webm';
  /** `mc_spot_candidates.measured`: medida REAL da saída (nunca o que o pedido dizia). */
  measured: Record<string, unknown>;
  framing: FramingResult;
  inspection: CandidateInspection;
}

/** `mc_spot_candidates.measured`: a saída conformada, o arquivo original e o plano aplicado. */
function measuredOf(args: {
  conformed: { widthPx: number; heightPx: number; durationMs: number };
  probe: Awaited<ReturnType<FfmpegRunner['probe']>>;
  plan: TalkConformPlan;
  totalMs: number;
  window: unknown;
}): Record<string, unknown> {
  const { conformed, probe, plan } = args;
  return {
    widthPx: conformed.widthPx,
    heightPx: conformed.heightPx,
    durationMs: conformed.durationMs,
    fps: MC_TALK_CONFORM_FPS,
    trimmedToMs: args.totalMs,
    originalDurationMs: probe.durationMs,
    originalWidthPx: probe.width,
    originalHeightPx: probe.height,
    action: plan.durationAction,
    window: args.window,
  };
}

/**
 * Ingest do candidato (design 10.6, passos 1 a 5): mede o arquivo baixado, corta ao áudio do plano
 * (segundos inteiros do OmniHuman, folga da Hedra), mede a SAÍDA real, estima a janela do clipe na
 * entrada enviada, valida o enquadramento contra a região e sinaliza texto/rosto inventados por
 * visão. Nada bloqueia pela inspeção; clipe curto demais e arquivo sem vídeo são falha de qualidade.
 */
@Injectable()
export class SpotIngestService {
  private readonly logger = new Logger(SpotIngestService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ffmpeg: FfmpegRunner,
    private readonly storage: McStorageService,
    private readonly modelFacing: SpotModelFacingService,
    private readonly inspection: SpotInspectionService,
    private readonly composedClip: SpotComposedClipService,
    private readonly cutout: SpotCharacterCutoutService,
  ) {}

  async ingest(ctx: ClipContext, clip: Buffer): Promise<IngestedClip> {
    const dir = await this.ffmpeg.createTempDir('spot-ingest-');
    try {
      const source = path.join(dir, 'source.mp4');
      await fs.writeFile(source, clip);
      const probe = await this.ffmpeg.probe(source);
      if (!probe.hasVideo || probe.durationMs == null) {
        throw new TerminalProviderError(
          'O arquivo do clipe não tem vídeo',
          'invalid_provider_output',
        );
      }
      const reference = await this.sentReference(ctx);
      const plan = planTalkConform({
        videoMs: probe.durationMs,
        audioMs: ctx.compiled.totalMs,
        videoWidth: probe.width,
        videoHeight: probe.height,
        tileWidth: reference?.width ?? null,
        tileHeight: reference?.height ?? null,
      });
      if (plan.durationAction === 'too_short') {
        throw new TerminalProviderError(
          `Clipe de ${probe.durationMs} ms para um áudio de ${ctx.compiled.totalMs} ms`,
          MC_CLIP_TOO_SHORT_ERROR_CODE,
        );
      }
      const conformed = await this.conform(ctx, { dir, source, plan });
      const analysis = await this.analyse(ctx, conformed.file, reference);
      const inspection = await this.inspect(ctx, conformed.file, reference);
      const measured = measuredOf({
        conformed,
        probe,
        plan,
        totalMs: ctx.compiled.totalMs,
        window: analysis.window,
      });
      const delivered = await this.composedClip.deliver({
        composed: ctx.composed,
        candidateId: ctx.candidate.id,
        dir,
        conformed,
        measured,
        framing: analysis.framing,
      });
      return { ...delivered, inspection };
    } finally {
      await this.ffmpeg.removeTempDir(dir);
    }
  }

  /** Corte ao áudio (`-t`), recorte para a razão enviada e clone do último quadro (até 300 ms). */
  private async conform(
    ctx: ClipContext,
    args: { dir: string; source: string; plan: TalkConformPlan },
  ) {
    const audio = await this.readAsset(ctx.compiled.audioAssetId);
    const audioPath = path.join(args.dir, 'audio.mp3');
    await fs.writeFile(audioPath, audio);
    const file = path.join(args.dir, 'conformed.mp4');
    const totalMs = ctx.compiled.totalMs;
    await this.ffmpeg.run(
      buildTalkConformArgs({
        videoPath: args.source,
        audioPath,
        output: file,
        plan: args.plan,
        audioDurationS: totalMs / 1000,
      }),
      { durationMs: totalMs, timeoutMs: 300_000 },
    );
    const probe = await this.ffmpeg.probe(file);
    const issue = conformedOutputIssue(probe, totalMs);
    if (issue) throw new TerminalProviderError(issue, 'invalid_provider_output');
    return {
      file,
      widthPx: probe.width,
      heightPx: probe.height,
      durationMs: probe.durationMs,
    };
  }

  /** O que o motor VIU: a mesma entrada da rodada, refeita localmente (sem custo). `null` = indisponível. */
  private async sentReference(ctx: ClipContext): Promise<SentReference | null> {
    try {
      const document = ctx.document;
      const art = await this.readAsset(document.art.assetId);
      return await sentReferenceOf(
        { modelFacing: this.modelFacing, cutout: this.cutout },
        { art, document, aspectRatios: ctx.engine.aspectRatios },
      );
    } catch (err) {
      this.logger.warn(
        `Entrada enviada ao motor indisponível para o alinhamento: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /** Janela (correlação de bordas) e enquadramento (caixa do movimento) sobre miniaturas de 128 px. */
  private async analyse(ctx: ClipContext, file: string, reference: SentReference | null) {
    const { document } = ctx;
    const fullFrame = document.mode === 'full_frame';
    const probe = await this.ffmpeg.probe(file);
    const size = reference
      ? thumbSize(reference.width, reference.height)
      : thumbSize(probe.width ?? 1, probe.height ?? 1);
    const frames = await extractGrayFrames(this.ffmpeg, {
      file,
      size,
      count: MOTION_FRAMES,
      durationMs: probe.durationMs ?? ctx.compiled.totalMs,
    });
    const regionPx = fullFrame
      ? { w: document.art.widthPx, h: document.art.heightPx }
      : (({ width, height }) => ({ w: width, h: height }))(
          boxToPixels(document.region, document.art),
        );
    const minScore = parseSpotConfig().alignMinScore;
    const estimate =
      reference && frames[0]
        ? estimateWindow(await this.grayOf(reference, size), frames[0])
        : { scale: 1, tx: 0, ty: 0, score: 0 };
    const placement = windowToPlacement(estimate, regionPx, minScore);
    const framing = judgeFraming({
      bbox: motionBox(frames),
      edgesOnFrame: regionFrameEdges(document.region, fullFrame),
      score: placement.score,
      lowScore: placement.lowScore,
      openEdges: composedOpenEdges(ctx.composed),
    });
    const { lowScore: _low, ...window } = placement;
    return { window, framing };
  }

  private async grayOf(reference: SentReference, size: { width: number; height: number }) {
    const data = await sharp(reference.png)
      .resize(size.width, size.height, { fit: 'fill' })
      .greyscale()
      .raw()
      .toBuffer();
    return { data: new Uint8Array(data), width: size.width, height: size.height } as GrayImage;
  }

  private async inspect(ctx: ClipContext, file: string, reference: SentReference | null) {
    const needsFrames = this.inspection.needsFrames();
    const frames = needsFrames
      ? await extractInspectionFrames(this.ffmpeg, file, ctx.compiled.totalMs)
      : [];
    return this.inspection.inspect({
      userId: ctx.spot.userId,
      mode: ctx.document.mode,
      reference: reference?.png ?? Buffer.alloc(0),
      frames,
      links: {
        spotId: ctx.spot.id,
        versionId: ctx.version.id,
        candidateId: ctx.candidate.id,
        executionId: ctx.execution.id,
        attempt: ctx.execution.attempt,
      },
    });
  }

  private async readAsset(assetId: string): Promise<Buffer> {
    const asset = await this.dataSource.getRepository(AnimationAsset).findOneBy({ id: assetId });
    const data = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
    if (!data) {
      throw new TerminalProviderError('Arquivo do spot não encontrado', 'missing_input_asset');
    }
    return data;
  }
}
