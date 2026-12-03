import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { galleryImageUrls } from './spot-gallery-urls';
import { assertOfferCount } from '../domain/spot-document.builder';
import { SPOT_PIECE_MAX_ITEMS } from '../domain/spot-piece-layout';
import {
  normalizeTypedItems,
  SpotPieceItem,
  SpotTypedItemInput,
} from '../domain/spot-piece-descriptor';

/**
 * Itens digitados (nome/preço + foto da galeria) validados e resolvidos: ordem do design 3.1
 * (contagem → nome/preço por item → existência da foto, 404). A galeria não tem dono por usuário
 * (D62): "existe" é a única checagem.
 */
@Injectable()
export class SpotGalleryItemsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async resolve(items: SpotTypedItemInput[], offersMax: number): Promise<SpotPieceItem[]> {
    assertOfferCount(items.length, Math.min(offersMax, SPOT_PIECE_MAX_ITEMS));
    return this.resolveItems(items);
  }

  /** Sem a checagem de contagem; `indexes` = posição original de cada item (ofertas mistas com o catálogo). */
  async resolveItems(
    items: SpotTypedItemInput[],
    indexes: number[] = items.map((_, i) => i),
  ): Promise<SpotPieceItem[]> {
    const typed = normalizeTypedItems(items, indexes);
    const ids = [...new Set(typed.map((item) => item.galleryImageId))];
    const urls = await galleryImageUrls(this.dataSource, ids);
    return typed.map((item, position) => {
      const itemIndex = indexes[position];
      const imageUrl = urls.get(item.galleryImageId);
      if (!imageUrl) {
        throw new NotFoundException({
          code: 'SPOT_GALLERY_IMAGE_NOT_FOUND',
          message: `A foto do item ${itemIndex + 1} não está mais na galeria.`,
          details: { itemIndex, galleryImageId: item.galleryImageId },
        });
      }
      return { ...item, imageUrl };
    });
  }
}
