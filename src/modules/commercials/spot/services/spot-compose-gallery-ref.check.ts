import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import { galleryImageUrls } from './spot-gallery-urls';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';

/** A foto de cada card ainda está na galeria; a que sumiu volta como `gallery_image` com o card em `elementId`. */
@Injectable()
export class SpotComposeGalleryRefCheck implements SpotComposeReferenceCheck {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async check(ctx: { document: SpotComposeDescriptor }): Promise<SpotComposeMissingRef[]> {
    const blocks = composeBlocksOf(ctx.document, 'offers');
    const ids = [
      ...new Set(blocks.flatMap((block) => block.cards.map((card) => card.galleryImageId))),
    ];
    const urls = await galleryImageUrls(this.dataSource, ids);
    return blocks.flatMap((block) =>
      block.cards
        .filter((card) => !urls.has(card.galleryImageId))
        .map((card) => ({
          kind: 'gallery_image' as const,
          id: card.galleryImageId,
          blockId: block.id,
          elementId: card.id,
          notFound: {
            code: 'SPOT_GALLERY_IMAGE_NOT_FOUND',
            message: `A foto de "${card.name}" não está mais na galeria.`,
          },
        })),
    );
  }
}
