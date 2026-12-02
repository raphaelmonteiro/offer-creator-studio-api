import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FfmpegRunner } from '../../../shared/ffmpeg/ffmpeg-runner';
import { AnimationAsset } from '../../../shared/media-assets/animation-asset.entity';
import {
  ElevenLabsCharacterAlignment,
  ElevenLabsProvider,
} from '../../../shared/providers/elevenlabs.provider';
import { TerminalProviderError } from '../../../shared/providers/provider-errors';
import { syntheticAlignment } from '../domain/mc-captions';
import {
  estimateSpeechSeconds,
  MC_MOCK_TTS_MAX_S_DEFAULT,
  mockTtsMaxS,
} from '../domain/mc-speech-estimate';
import { McStepStatus } from '../domain/mc-state-machines';
import { McScript, McStepType } from '../domain/mc-types';
import { McCharacterKit } from '../entities/mc-character-kit.entity';
import { McProject } from '../entities/mc-project.entity';
import { McScene } from '../entities/mc-scene.entity';
import { McPipelineService } from '../services/mc-pipeline.service';
import { mockSilentMp3 } from '../services/mc-mock-voice';
import { McStorageService } from '../services/mc-storage.service';
import {
  MC_TTS_FALLBACK_MODEL,
  MC_TTS_PRIMARY_MODEL,
  synthesizeWithModelFallback,
} from '../services/mc-tts-synthesis';
import { McVoicesService } from '../services/mc-voices.service';
import { kitVoiceDelivery, McVoiceDelivery } from '../domain/mc-voice-delivery';

export { MC_TTS_PRIMARY_MODEL, MC_TTS_FALLBACK_MODEL };

/** Duração do mp3 de silêncio do provider mock (segundos) — legado. */
const MOCK_TTS_DURATION_S = 2;

/**
 * A estimativa de duração da fala (15 chars/s) e o cap do mock mudaram-se para
 * `domain/mc-speech-estimate` (o diretor F1 divide a narração com a mesma
 * régua); o reexport preserva os imports existentes.
 */
export { estimateSpeechSeconds, MC_MOCK_TTS_MAX_S_DEFAULT, mockTtsMaxS };

/**
 * Falas VIZINHAS da cena no roteiro (D7: prosódia de uma fala por chamada —
 * `previous_text`/`next_text` da ElevenLabs). SÓ para cenas `talk_tile`
 * (formatos novos, uma fala = um clipe): presenter/action_voiceover do F3 e o
 * legado seguem sem contexto, com o TTS de sempre. Localiza a cena pela
 * identidade (v2) ou pela posição (legado); vizinhas sem fala contam como
 * ausentes.
 */
export function neighbourDialogues(
  script: Pick<McScript, 'scenes'> | null | undefined,
  scene: { scriptSceneId?: string | null; idx: number },
): { previousText: string | null; nextText: string | null } {
  const scenes = [...(script?.scenes ?? [])].sort((a, b) => a.idx - b.idx);
  const position = scene.scriptSceneId
    ? scenes.findIndex((s) => s.sceneId === scene.scriptSceneId)
    : scenes.findIndex((s) => s.idx === scene.idx);
  if (position < 0 || scenes[position].sceneType !== 'talk_tile') {
    return { previousText: null, nextText: null };
  }
  const text = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);
  return {
    previousText: text(scenes[position - 1]?.dialogue),
    nextText: text(scenes[position + 1]?.dialogue),
  };
}

/**
 * Consumer da fila mc.tts (conc. 4, plano §6.4): sintetiza a fala da cena com
 * a VOZ DO KIT (multilingual_v2 → fallback eleven_v3, plano §5.3), salva o
 * asset kind `audio` (contentHash = input_hash do step) e consome o custo no
 * sucesso. O CACHE por hash é resolvido ANTES, na materialização
 * (skipped_cached) — este processor só roda quando não houve hit.
 *
 * MC_PIPELINE_PROVIDER=mock: mp3 de silêncio (2s) gerado por ffmpeg — o e2e
 * completo em mock não gasta um centavo de API.
 */
@Injectable()
export class McTtsProcessor {
  private readonly logger = new Logger(McTtsProcessor.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly pipeline: McPipelineService,
    private readonly elevenLabs: ElevenLabsProvider,
    private readonly voices: McVoicesService,
    private readonly ffmpeg: FfmpegRunner,
    private readonly storage: McStorageService,
  ) {}

  private provider(): string {
    return process.env.MC_PIPELINE_PROVIDER || 'mock';
  }

  async process({ stepId }: { stepId: string; projectId?: string }): Promise<void> {
    const step = await this.pipeline.claimStep(stepId, McStepType.TTS);
    if (!step || !step.sceneId) return;

    const scene = await this.dataSource.getRepository(McScene).findOneBy({ id: step.sceneId });
    const project = await this.dataSource
      .getRepository(McProject)
      .findOneBy({ id: step.projectId });
    if (!scene || !project) return;

    try {
      if (!scene.dialogue) {
        throw new TerminalProviderError('Cena sem fala não gera TTS', 'scene_without_dialogue');
      }
      const kit = await this.dataSource
        .getRepository(McCharacterKit)
        .findOneByOrFail({ id: project.kitId });
      if (this.provider() !== 'mock' && !kit.voiceId) {
        throw new TerminalProviderError('Kit aprovado sem voz definida', 'kit_voice_missing');
      }

      // Blindagem: kits aprovados antes da correção do resolve guardaram o id
      // da LINHA do catálogo em voiceId (ElevenLabs responde 400 invalid_uid).
      // O resolve aceita ambos os formatos e valida contra o catálogo VISÍVEL
      // para o dono do kit (D10) — voz de outro tenant não gera TTS.
      const providerVoiceId =
        this.provider() === 'mock'
          ? null
          : await this.voices.resolveProviderVoiceId(kit.userId, kit.voiceId as string);
      const v2 = step.phase != null;
      const { audio, alignment } =
        this.provider() === 'mock'
          ? await this.mockVoice(
              scene.dialogue,
              v2 ? estimateSpeechSeconds(scene.dialogue) : MOCK_TTS_DURATION_S,
            )
          : await this.synthesizeWithFallback(
              scene.dialogue,
              providerVoiceId as string,
              kitVoiceDelivery(kit),
              neighbourDialogues(project.script, scene),
            );
      // Duração MEDIDA (probe) — base do planejamento de voiceover e do
      // manifesto de preparação (ADR §3.6: usar a duração medida do TTS).
      const durationMs = await this.measureDurationMs(audio);

      const relDir = this.storage.sceneRelDir(
        project.userId,
        project.id,
        scene.idx,
        scene.generation,
      );
      const fileUrl = await this.storage.saveFile(relDir, `voice-${Date.now()}.mp3`, audio);

      await this.dataSource.transaction(async (manager) => {
        const asset = await manager.getRepository(AnimationAsset).save({
          userId: project.userId,
          kind: 'audio' as const,
          status: 'ready' as const,
          name: `Voz cena ${scene.idx + 1} — ${(scene.dialogue ?? '').slice(0, 40)}`,
          origin: 'ai_generated' as const,
          fileUrl,
          mimeType: 'audio/mpeg',
          fileSize: String(audio.length),
          durationMs,
          contentHash: step.inputHash, // lookup de cache §6.3 (materialização)
          metadata: {
            projectId: project.id,
            sceneId: scene.id,
            generation: scene.generation,
            voiceId: kit.voiceId,
            provider: this.provider(),
            ...(v2
              ? {
                  scriptSceneId: scene.scriptSceneId,
                  attempt: step.attempt,
                  projectRevision: step.projectRevision,
                }
              : {}),
            // Alinhamento por caractere: fonte das LEGENDAS queimadas da
            // montagem (plano §5.4 — sem ASR). Viaja no asset porque o cache
            // por hash reaproveita o áudio ENTRE projetos: quem reusa o áudio
            // reusa a legenda, sem chamar a ElevenLabs de novo.
            ...(alignment ? { alignment } : {}),
          },
        });
        await this.pipeline.completeStepAndAdvance(manager, step, {
          from: McStepStatus.RUNNING,
          outputAssetId: asset.id,
          provider: this.provider(),
          consumeOnSuccess: true, // síncrono barato: consumo no sucesso (§6.7)
        });
      });
    } catch (err) {
      this.logger.error(`TTS ${stepId} falhou: ${(err as Error).message}`);
      await this.pipeline.failStep(step, McStepStatus.RUNNING, err, { fallbackCode: 'tts_failed' });
    }
  }

  /**
   * Cadeia multilingual_v2 → eleven_v3 (compartilhada com o spot: `mc-tts-synthesis`). Mesmo perfil
   * de entrega do preview (velocidade/expressividade do KIT); as falas vizinhas vão como contexto
   * de prosódia (D7), nunca são faladas.
   */
  private async synthesizeWithFallback(
    text: string,
    voiceId: string,
    delivery: McVoiceDelivery,
    context: { previousText: string | null; nextText: string | null } = {
      previousText: null,
      nextText: null,
    },
  ): Promise<{ audio: Buffer; alignment: ElevenLabsCharacterAlignment | null }> {
    return synthesizeWithModelFallback(this.elevenLabs, { text, voiceId, delivery, context });
  }

  /** Voz mock: tom baixo + alinhamento SINTÉTICO uniforme (legendas rodam no e2e de custo zero). */
  private async mockVoice(
    dialogue: string,
    durationS: number = MOCK_TTS_DURATION_S,
  ): Promise<{ audio: Buffer; alignment: ElevenLabsCharacterAlignment }> {
    return {
      audio: await mockSilentMp3(this.ffmpeg, durationS),
      alignment: syntheticAlignment(dialogue, durationS),
    };
  }

  /** Duração medida por ffprobe (null quando o probe falha — nunca derruba o TTS). */
  private async measureDurationMs(audio: Buffer): Promise<number | null> {
    const dir = await this.ffmpeg.createTempDir('mc-tts-probe-');
    const file = path.join(dir, 'voice.mp3');
    try {
      await fs.writeFile(file, audio);
      const probe = await this.ffmpeg.probe(file);
      return probe.durationMs ?? null;
    } catch (err) {
      this.logger.warn(`Probe do áudio falhou (${(err as Error).message}) — duração desconhecida.`);
      return null;
    } finally {
      await this.ffmpeg.removeTempDir(dir);
    }
  }
}
