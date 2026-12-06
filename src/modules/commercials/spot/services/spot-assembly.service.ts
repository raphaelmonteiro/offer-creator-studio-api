import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { mcRenderAssetBaseUrl } from '../../domain/mc-render.config';
import { McStorageService } from '../../services/mc-storage.service';
import { outputSize } from '../../spot-canvas/spot-canvas.geometry';
import { buildSpotCanvasProps } from '../domain/spot-canvas-props';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { SpotFinalizeService } from './spot-finalize.service';
import { SpotRendererService } from './spot-renderer';

export interface AssembleArgs {
  userId: string;
  spotId: string;
  versionId: string;
  versionNumber: number;
  document: SpotDocument;
  compiled: SpotCompiled;
  /** Clipe escolhido (já conformado ao áudio no ingest). */
  clipAssetId: string;
  /** Janela estimada no ingest (1.10). */
  window?: { scale: number; dx: number; dy: number };
  /** As razões que o motor da tomada escolhida aceita; só o spot composto as usa (a caixa do personagem, task 1.22). */
  engineAspectRatios?: string[] | null;
  onProgress?: (pct: number) => Promise<void> | void;
}

const missingMedia = () =>
  new TerminalProviderError('Mídia do spot não encontrada', 'missing_input_asset');

/**
 * Montagem final do spot: props do `SpotCanvas` (arte intocada + clipe na região + camadas por
 * código + destaque) → render (Remotion ou mock ffmpeg) → finalize (loudnorm, perfil do canal) →
 * asset `spot_final` no bucket, por cópia em stream e rename (escrita atômica). A máquina de estados
 * (`approved → assembling → finalized`) e a fila `mc.render`/`mc.ffmpeg` entram com a escolha da
 * tomada (task 1.12), que chama este serviço.
 */
@Injectable()
export class SpotAssemblyService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly renderer: SpotRendererService,
    private readonly finalizer: SpotFinalizeService,
    private readonly storage: McStorageService,
    private readonly ffmpeg: FfmpegRunner,
  ) {}

  /** As mídias da montagem: a arte (o plano de trás no spot composto), o clipe e o áudio. */
  private async loadAssets(args: AssembleArgs) {
    const assets = this.dataSource.getRepository(AnimationAsset);
    const [art, clip, audio] = await Promise.all([
      assets.findOneBy({ id: args.document.art.assetId }),
      assets.findOneBy({ id: args.clipAssetId }),
      assets.findOneBy({ id: args.compiled.audioAssetId }),
    ]);
    if (!art?.fileUrl || !clip?.fileUrl || !audio?.fileUrl) throw missingMedia();
    const composed = args.document.art.kind === 'composed' ? args.document.art.composed : null;
    return { art, clip, audio, planes: composed ? await this.composedPlanes(composed) : null };
  }

  /**
   * No spot composto (change 62, task 1.9) vêm também o plano da frente (se a peça tem) e a arte achatada, de onde o
   * destaque `lift` tira os pixels do card. Um dos dois que a peça tem e não está no armazenamento é erro terminal.
   */
  private async composedPlanes(composed: {
    foregroundAssetId: string | null;
    flatAssetId: string;
  }) {
    const assets = this.dataSource.getRepository(AnimationAsset);
    const [foreground, flat] = await Promise.all([
      composed.foregroundAssetId ? assets.findOneBy({ id: composed.foregroundAssetId }) : null,
      assets.findOneBy({ id: composed.flatAssetId }),
    ]);
    if (!flat?.fileUrl || (composed.foregroundAssetId && !foreground?.fileUrl)) {
      throw missingMedia();
    }
    return { foreground, flat };
  }

  async assemble(args: AssembleArgs): Promise<AnimationAsset> {
    const { art, clip, audio, planes } = await this.loadAssets(args);
    const base = mcRenderAssetBaseUrl();
    const props = buildSpotCanvasProps({
      document: args.document,
      compiled: args.compiled,
      urls: {
        art: `${base}${art.fileUrl}`,
        clip: `${base}${clip.fileUrl}`,
        audio: `${base}${audio.fileUrl}`,
        layerImages: layerImageUrls(args.document, base),
        ...(planes
          ? {
              foreground: planes.foreground ? `${base}${planes.foreground.fileUrl}` : null,
              highlight: `${base}${planes.flat.fileUrl}`,
            }
          : {}),
      },
      window: args.window,
      engineAspectRatios: args.engineAspectRatios,
    });
    const tempDir = await this.ffmpeg.createTempDir('spot-assembly-');
    try {
      const composed = path.join(tempDir, 'composed.mp4');
      await this.renderer.render({
        props,
        files: this.localFiles({ art, clip, audio, foreground: planes?.foreground ?? null }),
        outputPath: composed,
        onProgress: args.onProgress,
      });
      const final = path.join(tempDir, 'final.mp4');
      const size = outputSize(args.document.art);
      const done = await this.finalizer.finalize({
        sourcePath: composed,
        outputPath: final,
        channel: args.document.finish.channel,
        width: size.width,
        height: size.height,
        durationMs: args.compiled.totalMs,
      });
      return await this.publish(args, final, done.sizeBytes);
    } finally {
      await this.ffmpeg.removeTempDir(tempDir);
    }
  }

  /** Os arquivos locais que o mock lê; o plano da frente é a quarta entrada, só do spot composto que o tem. */
  private localFiles(assets: {
    art: AnimationAsset;
    clip: AnimationAsset;
    audio: AnimationAsset;
    foreground: AnimationAsset | null;
  }) {
    const local = (asset: AnimationAsset) => {
      const file = this.storage.absoluteFromUrl(asset.fileUrl as string);
      if (!file) throw new TerminalProviderError('Mídia fora do bucket', 'missing_input_asset');
      return file;
    };
    return {
      art: local(assets.art),
      clip: local(assets.clip),
      audio: local(assets.audio),
      ...(assets.foreground ? { foreground: local(assets.foreground) } : {}),
    };
  }

  private async publish(args: AssembleArgs, finalPath: string, sizeBytes: number) {
    const relDir = this.storage.spotRelDir(args.userId, args.spotId, args.versionNumber);
    const target = await this.storage.prepareStreamTarget(relDir, `final-${Date.now()}.mp4`);
    await this.storage.copyFile(finalPath, target.partPath);
    await fs.rename(target.partPath, target.finalPath);
    return this.dataSource.getRepository(AnimationAsset).save({
      userId: args.userId,
      kind: 'spot_final' as const,
      status: 'ready' as const,
      name: `Vídeo final do spot v${args.versionNumber}`,
      origin: 'ai_generated' as const,
      fileUrl: target.url,
      mimeType: 'video/mp4',
      fileSize: String(sizeBytes),
      durationMs: args.compiled.totalMs,
      metadata: { spotId: args.spotId, versionId: args.versionId, clipAssetId: args.clipAssetId },
    });
  }
}

/**
 * Foto nova de `update_offer` (camada `image`): a imagem do produto no snapshot da oferta ligada
 * à região. URL relativa do catálogo (`/uploads/...`) ganha a base que o navegador do render enxerga.
 */
export function layerImageUrls(document: SpotDocument, base: string): Record<string, string> {
  const urls: Record<string, string> = {};
  for (const region of document.coverage.regions) {
    if (region.layer.source !== 'image') continue;
    const beat = document.beats.find((b) => b.kind === 'offer' && b.id === region.offerBeatId);
    const src = beat && beat.kind === 'offer' ? beat.snapshot.imageUrl : null;
    if (src) urls[region.id] = /^https?:\/\//.test(src) ? src : `${base}${src}`;
  }
  return urls;
}
