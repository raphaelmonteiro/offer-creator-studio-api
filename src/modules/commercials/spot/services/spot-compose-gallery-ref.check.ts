import { Injectable } from '@nestjs/common';
import { composeGalleryRefsOf } from '../domain/spot-compose-gallery-refs-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';

/**
 * Cada foto da galeria que a peça usa ainda está lá; a que sumiu volta como `gallery_image` com o card ou o elemento em
 * `elementId` (`null` no fundo). A consulta é do carregador (`loaded.galleryUrls`), não se faz outra.
 */
@Injectable()
export class SpotComposeGalleryRefCheck implements SpotComposeReferenceCheck {
  async check(ctx: {
    document: SpotComposeDescriptor;
    loaded: SpotComposeRuleContext;
  }): Promise<SpotComposeMissingRef[]> {
    return composeGalleryRefsOf(ctx.document)
      .filter((ref) => !ctx.loaded.galleryUrls.has(ref.imageId))
      .map((ref) => ({
        kind: 'gallery_image' as const,
        id: ref.imageId,
        blockId: ref.blockId,
        elementId: ref.elementId,
        notFound: {
          code: 'SPOT_GALLERY_IMAGE_NOT_FOUND',
          message: `${ref.label} não está mais na galeria.`,
        },
      }));
  }
}
