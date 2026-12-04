import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { CommercialsService } from '../../commercials.service';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import type { SpotComposeVideoRequest } from '../domain/spot-compose-video-body';
import { buildComposedSpotDocument } from '../domain/spot-composed-document';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import {
  SpotComposedArtAssetsService,
  SpotComposedStoredArt,
} from './spot-composed-art-assets.service';
import type { SpotComposePinnedCharacter } from './spot-compose-video-checks';
import { spotCharacterOf } from './spot-create-input';
import { galleryImageUrls } from './spot-gallery-urls';
import { insertNewSpot } from './spot-new-spot-rows';

/** Os arquivos já gravados de uma criação: quem chama os apaga (`discard`) se a transação falhar depois de `persist` gravá-los. */
export interface SpotComposeWritten {
  stored: SpotComposedStoredArt | null;
}

/** O que a criação grava, já conferido: o rascunho, o personagem fixado, a estimativa que o operador viu e os arquivos da arte. */
export interface SpotComposeVideoWrite {
  draft: McSpotComposeDraft;
  character: SpotComposePinnedCharacter;
  estimate: { usd: number; durationS: number };
  request: SpotComposeVideoRequest;
  written: SpotComposeWritten;
}

/**
 * A gravação da criação do vídeo (D-15): monta o documento do spot composto e, na transação que já tem a trava do
 * rascunho, grava as linhas da arte, o spot, a versão 1, o evento e o `spotId` do rascunho. Os arquivos da arte são
 * gravados antes (`write`) e apagados se a transação falhar (`discard`).
 */
@Injectable()
export class SpotComposeVideoWriter {
  private readonly logger = new Logger(SpotComposeVideoWriter.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly art: SpotComposedArtAssetsService,
    private readonly commercials: CommercialsService,
  ) {}

  /** Grava os arquivos e, no `manager`, as linhas e o `spotId` do rascunho; devolve o id do spot. */
  async persist(manager: EntityManager, write: SpotComposeVideoWrite): Promise<string> {
    const { draft, character, written } = write;
    const stored = await this.art.write(draft.userId, write.request);
    written.stored = stored;
    const descriptorHash = composeDescriptorHash(draft.document);
    const { title, document } = buildComposedSpotDocument({
      draft: { id: draft.id, title: draft.title, tier: draft.tier, preset: draft.preset },
      descriptor: draft.document,
      descriptorHash,
      character: spotCharacterOf(character),
      art: {
        backAssetId: stored.back.assetId,
        foregroundAssetId: stored.front?.assetId ?? null,
        flatAssetId: stored.flat.assetId,
        flatHash: stored.flat.hash,
      },
      estimate: write.estimate,
      imageUrls: await galleryImageUrls(this.dataSource, cardImageIds(draft)),
    });
    const origin = { userId: draft.userId, draftId: draft.id, format: draft.document.format };
    await this.art.register(manager, { ...origin, descriptorHash }, stored);
    const { spot } = await insertNewSpot(manager, this.commercials, {
      userId: draft.userId,
      title,
      kit: character.kit,
      bible: character.bible,
      tier: draft.tier,
      mode: 'over_art',
      document,
      eventDetail: { composedDraftId: draft.id },
    });
    await manager.update(McSpotComposeDraft, { id: draft.id }, { spotId: spot.id });
    return spot.id;
  }

  /** Apaga os arquivos de uma criação que falhou; uma falha ao apagar só vai para o log (o erro que chega à rota é o da criação). */
  async discard(written: SpotComposeWritten): Promise<void> {
    if (!written.stored) return;
    try {
      await this.art.discard(written.stored);
    } catch (err) {
      this.logger.warn(`Arquivos da arte não apagados: ${(err as Error).message}`);
    }
  }
}

/** Os ids de foto dos cards do descritor, sem repetir. */
function cardImageIds(draft: McSpotComposeDraft): string[] {
  const cards = composeBlocksOf(draft.document, 'offers').flatMap((block) => block.cards);
  return [...new Set(cards.map((card) => card.galleryImageId))];
}
