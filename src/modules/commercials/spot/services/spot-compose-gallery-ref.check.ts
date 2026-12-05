import { Injectable } from '@nestjs/common';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';

/**
 * A foto de cada card ainda está na galeria; a que sumiu volta como `gallery_image` com o card em `elementId`. A consulta
 * é do carregador (`loaded.galleryUrls`), não se faz outra.
 */
@Injectable()
export class SpotComposeGalleryRefCheck implements SpotComposeReferenceCheck {
  async check(ctx: {
    document: SpotComposeDescriptor;
    loaded: SpotComposeRuleContext;
  }): Promise<SpotComposeMissingRef[]> {
    return composeBlocksOf(ctx.document, 'offers').flatMap((block) =>
      block.cards
        .filter((card) => !ctx.loaded.galleryUrls.has(card.galleryImageId))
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
