import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { CommercialsService } from '../../commercials.service';
import { mergeVoiceDelivery, resolveVoiceDelivery } from '../../domain/mc-voice-delivery';
import { McStorageService } from '../../services/mc-storage.service';
import { beatTtsText } from '../domain/spot-beats';
import { computeCompileHash, SPOT_COMPILER_VERSION, SpotCompiled } from '../domain/spot-compiled';
import { ceilCredits } from '../domain/spot-credits';
import { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { planSpotEngine, SpotPlanError } from '../domain/spot-planner';
import { assertDocumentPreparable } from '../domain/spot-prepare-rules';
import { SpokenBeat } from '../domain/spot-spoken-check';
import { buildHighlights, buildSpotTimeline } from '../domain/spot-timeline';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { spliceBeatAudio } from './spot-audio-tools';
import { recordSpotAdminAlertOnce } from './spot-admin-alert';
import { spotFailureFrom } from './spot-failure';
import { SpotSpokenCheckService } from './spot-spoken-check.service';
import { SpotStateService } from './spot-state.service';
import { BeatTtsResult, SpotTtsService } from './spot-tts.service';

/** Monta o `SpotCompiled` (beats com tempos, destaques, hash) a partir das peças já medidas. */
function assembleCompiled(args: {
  document: SpotDocument;
  results: BeatTtsResult[];
  timeline: ReturnType<typeof buildSpotTimeline>;
  audioAsset: AnimationAsset;
  spliced: { durationMs: number };
}): SpotCompiled {
  const { document, results, timeline } = args;
  return {
    compileHash: computeCompileHash(document),
    compilerVersion: SPOT_COMPILER_VERSION,
    audioAssetId: args.audioAsset.id,
    totalMs: args.spliced.durationMs,
    beats: timeline.beats.map((t, i) => ({
      beatId: t.beatId,
      ttsAssetId: results[i].assetId,
      ttsText: beatTtsText(document.beats[i], document.character.lexicon),
      startMs: t.startMs,
      endMs: t.endMs,
      speechStartMs: t.speechStartMs,
      speechEndMs: t.speechEndMs,
      durationMs: t.durationMs,
      spokenCheck: null,
    })),
    highlights: buildHighlights(document, timeline.beats),
    warnings: [],
    engine: null,
  };
}

export interface SpotCompileJob {
  spotId: string;
  versionId: string;
  /** "Gerar a fala de novo" de um beat: ignora o cache só dele. */
  regenerateBeatId?: string;
}

/**
 * Compilador do roteiro (design 10; worker, fila `mc.spot`): TTS por beat (cache por hash), emenda
 * com silêncios de 200 ms, duração MEDIDA, timeline com a janela de fala real, destaques e o motor
 * previsto. Duração fora da faixa NÃO derruba: a versão chega a `compiled` com aviso e a cotação
 * recusa (design 10.2, passo 4). Falha de fornecedor/regra vai a `needs_attention` com texto do
 * catálogo. Job duplicado ou atrasado (versão fora de `compiling`) é no-op.
 */
@Injectable()
export class SpotCompileService {
  private readonly logger = new Logger(SpotCompileService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tts: SpotTtsService,
    private readonly ffmpeg: FfmpegRunner,
    private readonly storage: McStorageService,
    private readonly state: SpotStateService,
    private readonly commercials: CommercialsService,
    private readonly transitions: TaskTransitionService,
    private readonly spoken: SpotSpokenCheckService,
  ) {}

  async compile(job: SpotCompileJob): Promise<void> {
    const version = await this.dataSource
      .getRepository(McSpotVersion)
      .findOneBy({ id: job.versionId, spotId: job.spotId });
    const spot = await this.dataSource.getRepository(McSpot).findOneBy({ id: job.spotId });
    if (!version || !spot || version.status !== 'compiling') return;
    try {
      const document = migrateSpotDocument(version.document);
      assertDocumentPreparable(document, parseSpotConfig().offersMax);
      const built = await this.build({ spot, version, document, regenerate: job.regenerateBeatId });
      await this.complete(spot, version, built.compiled, built.usd);
    } catch (err) {
      this.logger.warn(
        `Spot ${spot.id} v${version.version}: compilação falhou: ${(err as Error).message}`,
      );
      await this.fail(spot, version, err);
    }
  }

  private async build(args: {
    spot: McSpot;
    version: McSpotVersion;
    document: SpotDocument;
    regenerate?: string;
  }): Promise<{ compiled: SpotCompiled; usd: number }> {
    const { spot, document } = args;
    const results = await this.synthesizeAll(args);
    const buffers = await Promise.all(
      results.map(async (r, i) => {
        const audio = await this.storage.readUploadsFile(r.fileUrl);
        if (!audio) throw new Error('Arquivo de fala do beat não encontrado');
        return { beatId: document.beats[i].id, durationMs: r.durationMs, audio };
      }),
    );
    const spliced = await spliceBeatAudio(this.ffmpeg, buffers);
    const audioAsset = await this.saveAudio(spot, args.version, spliced);
    const timeline = buildSpotTimeline(
      results.map((r, i) => ({
        beatId: document.beats[i].id,
        durationMs: r.durationMs,
        alignment: r.alignment,
      })),
    );
    const compiled = assembleCompiled({ document, results, timeline, audioAsset, spliced });
    const sttUsd = await this.checkSpoken({
      spot,
      version: args.version,
      document,
      compiled,
      audio: spliced.buffer,
    });
    this.planEngine(document, compiled);
    return { compiled, usd: results.reduce((sum, r) => sum + r.usd, 0) + sttUsd };
  }

  /**
   * Conferência do falado por STT (1.11): o resultado entra em `compiled` (por beat e em avisos
   * pt-BR) e nunca bloqueia sozinho; STT fora do ar propaga e a versão vai a `needs_attention`.
   */
  private async checkSpoken(args: {
    spot: McSpot;
    version: McSpotVersion;
    document: SpotDocument;
    compiled: SpotCompiled;
    audio: Buffer;
  }): Promise<number> {
    const { document, compiled } = args;
    const beats: SpokenBeat[] = compiled.beats.map((b, i) => {
      const beat = document.beats[i];
      return beat.kind === 'offer'
        ? {
            beatId: b.beatId,
            kind: 'offer',
            startMs: b.startMs,
            endMs: b.endMs,
            name: beat.snapshot.name,
            price: beat.snapshot.price,
          }
        : { beatId: b.beatId, kind: beat.kind, startMs: b.startMs, endMs: b.endMs };
    });
    const result = await this.spoken.verify({
      userId: args.spot.userId,
      spotId: args.spot.id,
      versionId: args.version.id,
      audio: args.audio,
      audioAssetId: compiled.audioAssetId,
      audioMs: compiled.totalMs,
      beats,
    });
    for (const beat of compiled.beats)
      beat.spokenCheck = result.spokenChecks.get(beat.beatId) ?? null;
    compiled.warnings.push(...result.warnings);
    return result.usd;
  }

  /** TTS de cada beat em série (cache por hash; o beat regerado ignora o cache). */
  private async synthesizeAll(args: {
    spot: McSpot;
    version: McSpotVersion;
    document: SpotDocument;
    regenerate?: string;
  }): Promise<BeatTtsResult[]> {
    const { spot, version, document } = args;
    const delivery = mergeVoiceDelivery(resolveVoiceDelivery(), document.character.voiceDelivery);
    const results: BeatTtsResult[] = [];
    for (const beat of document.beats) {
      results.push(
        await this.tts.synthesizeBeat({
          userId: spot.userId,
          spotId: spot.id,
          versionId: version.id,
          versionNumber: version.version,
          beatId: beat.id,
          ttsText: beatTtsText(beat, document.character.lexicon),
          voiceId: document.character.voiceId,
          delivery,
          fresh: args.regenerate === beat.id,
        }),
      );
    }
    return results;
  }

  /** Motor previsto; duração fora da faixa vira aviso (a cotação recusa), outra recusa propaga. */
  private planEngine(document: SpotDocument, compiled: SpotCompiled): void {
    const ratio =
      (document.region.w * document.art.widthPx) / (document.region.h * document.art.heightPx);
    try {
      const plan = planSpotEngine({
        tier: document.tier,
        origin: document.character.origin,
        mode: document.mode,
        audioMs: compiled.totalMs,
        regionRatio: ratio,
      });
      compiled.engine = {
        key: plan.engine.key,
        model: plan.engine.model,
        resolution: plan.resolution,
        aspectRatio: plan.aspectRatio,
        requestAudioMs: plan.requestAudioMs,
      };
    } catch (err) {
      if (!(err instanceof SpotPlanError) || err.code !== 'SPOT_DURATION_OUT_OF_RANGE') throw err;
      compiled.warnings.push({
        code: err.code,
        message: err.message,
        details: err.details,
      });
    }
  }

  private async saveAudio(
    spot: McSpot,
    version: McSpotVersion,
    spliced: { buffer: Buffer; durationMs: number },
  ): Promise<AnimationAsset> {
    const relDir = this.storage.spotRelDir(spot.userId, spot.id, version.version);
    const fileUrl = await this.storage.saveFile(relDir, `audio-${Date.now()}.mp3`, spliced.buffer);
    return this.dataSource.getRepository(AnimationAsset).save({
      userId: spot.userId,
      kind: 'spot_audio' as const,
      status: 'ready' as const,
      name: `Áudio do roteiro — ${spot.title}`.slice(0, 120),
      origin: 'ai_generated' as const,
      fileUrl,
      mimeType: 'audio/mpeg',
      fileSize: String(spliced.buffer.length),
      durationMs: spliced.durationMs,
      metadata: { spotId: spot.id, versionId: version.id },
    });
  }

  /** compiling → compiled, com o custo do preparo (créditos = ceil do US$ das chamadas pagas). */
  private async complete(
    spot: McSpot,
    version: McSpotVersion,
    compiled: SpotCompiled,
    usd: number,
  ): Promise<void> {
    const credits = ceilCredits(usd);
    await this.dataSource.transaction(async (manager) => {
      await this.state.move(manager, {
        spotId: spot.id,
        versionId: version.id,
        from: 'compiling',
        to: 'compiled',
        patch: {
          compiled: compiled as unknown as Record<string, unknown>,
          compileHash: compiled.compileHash,
          failure: null,
          ownCredits: version.ownCredits + credits,
          accumulatedCredits: version.accumulatedCredits + credits,
        },
      });
    });
  }

  private async fail(spot: McSpot, version: McSpotVersion, err: unknown): Promise<void> {
    const { failure, alert } = spotFailureFrom(err);
    let line: string | null = null;
    await this.dataSource.transaction(async (manager) => {
      const moved = await this.state.move(manager, {
        spotId: spot.id,
        versionId: version.id,
        from: 'compiling',
        to: 'needs_attention',
        patch: { failure },
      });
      if (moved && alert) {
        line = await recordSpotAdminAlertOnce(
          manager,
          { commercials: this.commercials, transitions: this.transitions },
          spot,
          failure,
        );
      }
    });
    if (line) this.logger.error(line);
  }
}
