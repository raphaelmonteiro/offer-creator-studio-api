import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { ElevenLabsProvider } from '../../../../shared/providers/elevenlabs.provider';
import { ElevenLabsAlignment, syntheticAlignment } from '../../domain/mc-captions';
import { estimateSpeechSecondsRaw } from '../../domain/mc-speech-estimate';
import { McVoiceDelivery, voiceDeliveryKey } from '../../domain/mc-voice-delivery';
import { mockSilentMp3 } from '../../services/mc-mock-voice';
import { McStorageService } from '../../services/mc-storage.service';
import { MC_TTS_PRIMARY_MODEL, synthesizeWithModelFallback } from '../../services/mc-tts-synthesis';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { measureAudioMs } from './spot-audio-tools';
import { SpotExecutionService } from './spot-execution.service';
import { SpotLedgerService } from './spot-ledger.service';

export interface BeatTtsRequest {
  userId: string;
  spotId: string;
  versionId: string;
  versionNumber: number;
  beatId: string;
  /** Texto enviado ao TTS (já com o léxico). */
  ttsText: string;
  /** Id REAL da ElevenLabs (congelado da Bíblia no documento). */
  voiceId: string;
  delivery: McVoiceDelivery;
  /** Regerar a fala: ignora o cache e abre execução nova. */
  fresh?: boolean;
}

export interface BeatTtsResult {
  assetId: string;
  fileUrl: string;
  durationMs: number;
  alignment: ElevenLabsAlignment | null;
  cached: boolean;
  /** US$ estimado desta chamada (0 no cache e no mock); base dos créditos do preparo. */
  usd: number;
}

/** sha256(voz | modelo | perfil de entrega | texto): chave do cache do TTS por beat (design 10.2). */
export function beatTtsHash(
  req: Pick<BeatTtsRequest, 'voiceId' | 'delivery' | 'ttsText'>,
  model = MC_TTS_PRIMARY_MODEL,
): string {
  return createHash('sha256')
    .update(`${req.voiceId}|${model}|${voiceDeliveryKey(req.delivery)}|${req.ttsText}`)
    .digest('hex');
}

const isMock = () => (process.env.MC_PIPELINE_PROVIDER || 'mock') === 'mock';

/**
 * TTS de um beat do spot (design 10.2): voz da Bíblia, cadeia multilingual_v2 → eleven_v3 com
 * `with-timestamps`, asset `spot_tts` com o alinhamento, cache por hash do texto+voz (hit grava
 * ledger `ok` com custo 0), ledger `tts` por chamada (estimado, `estimate=true`). Mock: silêncio
 * por ffmpeg, sem ledger e sem custo. Duração é SEMPRE a medida por ffprobe.
 */
@Injectable()
export class SpotTtsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly elevenLabs: ElevenLabsProvider,
    private readonly ffmpeg: FfmpegRunner,
    private readonly storage: McStorageService,
    private readonly ledger: SpotLedgerService,
    private readonly executions: SpotExecutionService,
  ) {}

  async synthesizeBeat(req: BeatTtsRequest): Promise<BeatTtsResult> {
    const hash = beatTtsHash(req);
    const { execution } = await this.executions.begin({
      spotId: req.spotId,
      versionId: req.versionId,
      kind: 'tts',
      beatId: req.beatId,
      inputHash: hash,
      fresh: req.fresh,
    });
    const cached = req.fresh ? null : await this.findCached(req.userId, hash);
    if (cached) {
      await this.recordCacheHit(req, execution.id, execution.attempt, cached);
      await this.executions.finish(execution.id, 'skipped_cached', { resultAssetId: cached.id });
      return this.toResult(cached, true, 0);
    }
    try {
      const result = await this.generate(req, hash, execution.id, execution.attempt);
      await this.executions.finish(execution.id, 'succeeded', { resultAssetId: result.assetId });
      return result;
    } catch (err) {
      await this.executions.finish(execution.id, 'failed', {
        errorCode: (err as { code?: string }).code ?? 'tts_failed',
        errorMessage: (err as Error).message,
      });
      throw err;
    }
  }

  private findCached(userId: string, hash: string): Promise<AnimationAsset | null> {
    return this.dataSource.getRepository(AnimationAsset).findOne({
      where: { userId, kind: 'spot_tts', contentHash: hash, status: 'ready' },
      order: { createdAt: 'DESC' },
    });
  }

  private toResult(asset: AnimationAsset, cached: boolean, usd: number): BeatTtsResult {
    const alignment = (asset.metadata?.alignment ?? null) as ElevenLabsAlignment | null;
    return {
      assetId: asset.id,
      fileUrl: asset.fileUrl as string,
      durationMs: asset.durationMs ?? 0,
      alignment,
      cached,
      usd,
    };
  }

  private async recordCacheHit(
    req: BeatTtsRequest,
    executionId: string,
    attempt: number,
    asset: AnimationAsset,
  ): Promise<void> {
    if (isMock()) return;
    const id = await this.ledger.recordPaidCall({
      userId: req.userId,
      kind: 'tts',
      provider: 'elevenlabs',
      model: MC_TTS_PRIMARY_MODEL,
      attempt,
      estimatedUsd: 0,
      meta: { cached: true, beatId: req.beatId, assetId: asset.id },
      links: { spotId: req.spotId, versionId: req.versionId, executionId },
    });
    await this.ledger.settlePaidCall(id, { result: 'ok', actualUsd: 0, costSource: 'tariff' });
  }

  private async generate(
    req: BeatTtsRequest,
    hash: string,
    executionId: string,
    attempt: number,
  ): Promise<BeatTtsResult> {
    const mock = isMock();
    const estimatedUsd = mock
      ? 0
      : (req.ttsText.length * parseSpotConfig().ttsUsdPer1kChars) / 1000;
    const callId = mock
      ? null
      : await this.ledger.recordPaidCall({
          userId: req.userId,
          kind: 'tts',
          provider: 'elevenlabs',
          model: MC_TTS_PRIMARY_MODEL,
          attempt,
          estimatedUsd,
          meta: { beatId: req.beatId, chars: req.ttsText.length },
          links: { spotId: req.spotId, versionId: req.versionId, executionId },
        });
    let voice: { audio: Buffer; alignment: ElevenLabsAlignment | null; modelId: string };
    try {
      voice = mock ? await this.mockVoice(req.ttsText) : await this.realVoice(req);
    } catch (err) {
      if (callId) await this.ledger.settlePaidCall(callId, failureSettle(err));
      throw err;
    }
    if (callId) {
      await this.ledger.settlePaidCall(callId, {
        result: 'ok',
        actualUsd: estimatedUsd,
        costSource: 'tariff',
        meta: { effectiveModel: voice.modelId },
      });
    }
    const durationMs = await measureAudioMs(this.ffmpeg, voice.audio);
    if (!durationMs) throw new Error('Não foi possível medir a duração da fala gerada');
    const asset = await this.saveAsset(req, hash, voice, durationMs);
    return this.toResult(asset, false, estimatedUsd);
  }

  private realVoice(req: BeatTtsRequest) {
    return synthesizeWithModelFallback(this.elevenLabs, {
      text: req.ttsText,
      voiceId: req.voiceId,
      delivery: req.delivery,
    });
  }

  private async mockVoice(text: string) {
    const seconds = estimateSpeechSecondsRaw(text);
    return {
      audio: await mockSilentMp3(this.ffmpeg, seconds),
      alignment: syntheticAlignment(text, seconds),
      modelId: 'mock',
    };
  }

  private async saveAsset(
    req: BeatTtsRequest,
    hash: string,
    voice: { audio: Buffer; alignment: ElevenLabsAlignment | null; modelId: string },
    durationMs: number,
  ): Promise<AnimationAsset> {
    const relDir = this.storage.spotRelDir(req.userId, req.spotId, req.versionNumber);
    const fileUrl = await this.storage.saveFile(
      relDir,
      `tts-${req.beatId}-${Date.now()}.mp3`,
      voice.audio,
    );
    return this.dataSource.getRepository(AnimationAsset).save({
      userId: req.userId,
      kind: 'spot_tts' as const,
      status: 'ready' as const,
      name: `Fala do beat — ${req.ttsText.slice(0, 40)}`,
      origin: 'ai_generated' as const,
      fileUrl,
      mimeType: 'audio/mpeg',
      fileSize: String(voice.audio.length),
      durationMs,
      contentHash: hash,
      metadata: {
        spotId: req.spotId,
        versionId: req.versionId,
        beatId: req.beatId,
        voiceId: req.voiceId,
        modelId: voice.modelId,
        ttsText: req.ttsText,
        ...(voice.alignment ? { alignment: voice.alignment } : {}),
      },
    });
  }
}
