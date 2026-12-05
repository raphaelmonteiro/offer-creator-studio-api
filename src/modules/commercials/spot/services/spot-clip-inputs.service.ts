import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { McStorageService } from '../../services/mc-storage.service';
import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';
import { SpotClipFile } from '../domain/spot-clip-provider';
import { composedCharacterOf } from '../domain/spot-composed-character-of';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { medianBorderColor } from '../domain/spot-model-facing';
import { describeBackground, sideOppositeRegion } from '../domain/spot-presets';
import { SpotEngineCapability } from '../domain/spot-engines';
import { SpotCharacterCutoutService } from './spot-character-cutout.service';
import { SpotModelFacingService } from './spot-model-facing.service';
import { SpotTextVisionService } from './spot-text-vision.service';

/** Leitura da entrada que fica na execução (reentrega não refaz a visão paga). */
export interface RoundMeta {
  /** Razão suportada mais próxima (null = o motor escolhe pela imagem). */
  aspectRatio: string | null;
  /** Palavras do fundo e lado para os prompts dos presets. */
  background: string;
  side: 'left' | 'right';
  /** `false` = visão indisponível: a tomada segue ao gate humano com a nota de "não conferido". */
  checkedByVision: boolean;
  /**
   * Só no spot composto (change 62, contrato da 61): a cor de fundo da imagem que o motor recebeu
   * (`ModelFacingResult.keyColor`), que o ingest remove do clipe. Ausente nos modos atuais.
   */
  keyColor?: McCutoutKeyColor;
}

/** O que a rodada envia ao motor, montado UMA vez (mesmos arquivos para as duas tomadas). */
export interface RoundInputs extends RoundMeta {
  image: SpotClipFile;
  audio: SpotClipFile;
}

const missing = (what: string) =>
  new TerminalProviderError(`Arquivo ${what} do spot não encontrado`, 'missing_input_asset');

/**
 * Entrada do motor da rodada (design 10.6): recorte da região (`over_art`) ou quadro cheio com
 * os blocos cobertos trocados por cor lisa (`full_frame`, com conferência de texto por visão) e o
 * áudio emendado do plano. Nunca leva preço, nome, foto, logo nem texto da arte.
 */
@Injectable()
export class SpotClipInputsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: McStorageService,
    private readonly modelFacing: SpotModelFacingService,
    private readonly vision: SpotTextVisionService,
    private readonly cutout: SpotCharacterCutoutService,
  ) {}

  async build(args: {
    userId: string;
    spotId: string;
    versionId: string;
    document: SpotDocument;
    compiled: SpotCompiled;
    engine: SpotEngineCapability;
  }): Promise<RoundInputs> {
    const { document, compiled } = args;
    const art = await this.readAsset(document.art.assetId, 'da arte');
    const audio = await this.readAsset(compiled.audioAssetId, 'do áudio');
    const composedCharacter = composedCharacterOf(document);
    const built = await this.modelFacing.build({
      art,
      document,
      aspectRatios: args.engine.aspectRatios,
      characterCutout:
        document.contextSource === 'composite'
          ? await this.cutout.build(document.character.masterViewAssetId)
          : undefined,
      ...(composedCharacter ? { composedCharacter } : {}),
    });
    const checkedByVision =
      document.mode === 'full_frame'
        ? (await this.vision.assertNoLegibleText({
            image: built.image,
            userId: args.userId,
            links: { spotId: args.spotId, versionId: args.versionId },
          })) === true
        : true;
    return {
      image: { data: built.image, filename: 'spot-context.png', mime: 'image/png' },
      audio: { data: audio, filename: 'spot-audio.mp3', mime: 'audio/mpeg' },
      aspectRatio: built.aspectRatio,
      background: describeBackground(await this.borderColor(built.image)),
      side: sideOppositeRegion(document.region),
      checkedByVision,
      ...(built.keyColor ? { keyColor: built.keyColor } : {}),
    };
  }

  private async readAsset(assetId: string, what: string): Promise<Buffer> {
    const asset = await this.dataSource.getRepository(AnimationAsset).findOneBy({ id: assetId });
    const data = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
    if (!data) throw missing(what);
    return data;
  }

  private async borderColor(image: Buffer): Promise<[number, number, number]> {
    const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
    return medianBorderColor({
      data,
      width: info.width,
      height: info.height,
      channels: info.channels,
    });
  }
}
