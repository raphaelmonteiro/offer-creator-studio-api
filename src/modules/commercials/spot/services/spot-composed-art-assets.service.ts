import { Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { McStorageService } from '../../services/mc-storage.service';
import { SPOT_PIECE_SIZE, SpotPieceFormat } from '../domain/spot-piece-layout';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import { flattenComposedArt } from './spot-composed-art-flatten';

/** Um plano gravado em disco, ainda sem a linha de `animation_assets`. */
export interface SpotComposedStoredPlane {
  assetId: string;
  url: string;
  /** sha-256 do arquivo. */
  hash: string;
  bytes: number;
  plane: 'back' | 'front' | 'flat';
}

/** Os planos da arte de uma criação: `front` é `null` sem bloco na frente do personagem, e então `flat` é o próprio `back`. */
export interface SpotComposedStoredArt {
  back: SpotComposedStoredPlane;
  front: SpotComposedStoredPlane | null;
  flat: SpotComposedStoredPlane;
}

export interface SpotComposedArtOrigin {
  userId: string;
  draftId: string;
  format: SpotPieceFormat;
  descriptorHash: string;
  /** Metadado a mais só da linha do plano de trás (a recaptura do preço guarda ali o descritor novo e o uso único, D-19). */
  backMetadata?: Record<string, unknown>;
}

const planeOf = (
  plane: SpotComposedStoredPlane['plane'],
  url: string,
  id: string,
  file: Buffer,
) => ({
  assetId: id,
  url,
  hash: createHash('sha256').update(file).digest('hex'),
  bytes: file.length,
  plane,
});

/**
 * Os arquivos da arte do spot composto (D-13): o plano de trás, o da frente e a arte achatada, gravados em
 * `uploads/commercials/art/<usuário>/` com a escrita atômica do `McStorageService` e registrados em `animation_assets`
 * como `video_art` `imported` (a arte do Chroma capturada no navegador), cada um com o sha-256 do arquivo. A criação do
 * vídeo grava os arquivos (`write`) dentro da transação que trava o rascunho, depois das recusas e antes das linhas
 * (`register`); a arte recapturada grava antes da transação. Nas duas rotas, se a transação falha os arquivos são
 * apagados (`discardQuietly`): nunca asset sem arquivo, e nunca arquivo de outra criação (o nome leva o id do asset).
 */
@Injectable()
export class SpotComposedArtAssetsService {
  private readonly logger = new Logger(SpotComposedArtAssetsService.name);

  constructor(
    private readonly storage: McStorageService,
    private readonly files: SpotBackgroundFilesService,
  ) {}

  /**
   * Achata os planos e grava os arquivos; sem plano da frente grava só o de trás. Se um arquivo falha, os que já
   * estavam gravados são apagados e o erro segue.
   */
  async write(
    userId: string,
    planes: { art: Buffer; foreground: Buffer | null },
  ): Promise<SpotComposedStoredArt> {
    const dir = `commercials/art/${userId}`;
    const written: string[] = [];
    const save = async (plane: SpotComposedStoredPlane['plane'], file: Buffer) => {
      const id = randomUUID();
      const url = await this.storage.saveFile(dir, `compose-${plane}-${id}.png`, file);
      written.push(url);
      return planeOf(plane, url, id, file);
    };
    try {
      const back = await save('back', planes.art);
      if (!planes.foreground) return { back, front: null, flat: back };
      const front = await save('front', planes.foreground);
      const flat = await save('flat', await flattenComposedArt(planes.art, planes.foreground));
      return { back, front, flat };
    } catch (err) {
      await this.files.remove(written);
      throw err;
    }
  }

  /** Insere as linhas dos planos gravados, no `manager` da transação da criação. */
  async register(
    manager: EntityManager,
    origin: SpotComposedArtOrigin,
    stored: SpotComposedStoredArt,
  ): Promise<void> {
    const { widthPx, heightPx } = SPOT_PIECE_SIZE[origin.format];
    const planes = [stored.back, ...(stored.front ? [stored.front, stored.flat] : [])];
    await manager.insert(
      AnimationAsset,
      planes.map((plane) => ({
        id: plane.assetId,
        userId: origin.userId,
        kind: 'video_art' as const,
        status: 'ready' as const,
        name: `compose-${plane.plane}-${origin.draftId.slice(0, 8)}.png`,
        origin: 'imported' as const,
        fileUrl: plane.url,
        mimeType: 'image/png',
        width: widthPx,
        height: heightPx,
        fileSize: String(plane.bytes),
        hasAlpha: plane.plane === 'front',
        contentHash: plane.hash,
        metadata: {
          aspectRatio: origin.format,
          composedPlane: plane.plane,
          composedDraftId: origin.draftId,
          composedDescriptorHash: origin.descriptorHash,
          ...(plane.plane === 'back' ? origin.backMetadata : {}),
        },
      })),
    );
  }

  /** Apaga os arquivos de uma criação que não chegou ao commit; o que já não existe não é erro. */
  async discard(stored: SpotComposedStoredArt): Promise<void> {
    const urls = new Set([
      stored.back.url,
      stored.flat.url,
      ...(stored.front ? [stored.front.url] : []),
    ]);
    await this.files.remove([...urls]);
  }

  /**
   * `discard` de uma rota que já falhou: sem arquivos (`null`) não faz nada, e uma falha ao apagar só vai para o log,
   * porque o erro que chega à rota é o da criação, não o da limpeza.
   */
  async discardQuietly(stored: SpotComposedStoredArt | null): Promise<void> {
    if (!stored) return;
    try {
      await this.discard(stored);
    } catch (err) {
      this.logger.warn(`Arquivos da arte não apagados: ${(err as Error).message}`);
    }
  }
}
