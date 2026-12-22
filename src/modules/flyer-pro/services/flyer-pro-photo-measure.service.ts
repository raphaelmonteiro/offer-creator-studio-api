import { Injectable } from '@nestjs/common';
import { productBoxOf, ProductBox } from '../../../shared/image/product-box';
import { canonicalQuantity } from '../../ai/ean/gtin.util';
import { runWithConcurrency } from '../../ai/utils/run-with-concurrency.util';
import {
  GalleryPhotoMeasureService,
  GalleryPhotoRecord,
} from '../../gallery/gallery-photo-measure.service';
import { packageTypeOf, PhotoMeasure } from '../domain/flyer-pro-photo-measure';
import {
  FlyerProImageSizeService,
  PHOTO_MEASURE_CONCURRENCY,
} from './flyer-pro-image-size.service';

/** Por que a foto pedida ficou sem medida. */
export type PhotoMeasureError = 'PHOTO_NOT_FOUND' | 'PHOTO_UNREADABLE';

export interface PhotoMeasureEntry {
  /** O id como veio no pedido. */
  galleryImageId: string;
  measure: PhotoMeasure | null;
  error: PhotoMeasureError | null;
}

/** `undefined`: a foto não está na Galeria; `null`: está, mas o arquivo não pôde ser lido. */
function entryOf(
  galleryImageId: string,
  measure: PhotoMeasure | null | undefined,
): PhotoMeasureEntry {
  if (measure === undefined) return { galleryImageId, measure: null, error: 'PHOTO_NOT_FOUND' };
  return { galleryImageId, measure, error: measure ? null : 'PHOTO_UNREADABLE' };
}

/**
 * A medida de fotos da Galeria (change 71): a caixa e o fundo são medidos uma vez por foto e guardados com ela; a
 * quantidade e a embalagem são lidas dos metadados a cada pedido. Falha não é guardada.
 */
@Injectable()
export class FlyerProPhotoMeasureService {
  constructor(
    private readonly photos: GalleryPhotoMeasureService,
    private readonly files: FlyerProImageSizeService,
  ) {}

  /** Uma entrada por id pedido, na ordem; id repetido é medido uma vez. */
  async measure(galleryImageIds: string[]): Promise<PhotoMeasureEntry[]> {
    const wanted = [...new Set(galleryImageIds.map((id) => id.toLowerCase()))];
    const measured = await runWithConcurrency(
      await this.photos.findMany(wanted),
      PHOTO_MEASURE_CONCURRENCY,
      async (photo): Promise<[string, PhotoMeasure | null]> => [
        photo.id,
        await this.measureOf(photo),
      ],
    );
    const byId = new Map(measured);
    return galleryImageIds.map((id) => entryOf(id, byId.get(id.toLowerCase())));
  }

  private async measureOf(photo: GalleryPhotoRecord): Promise<PhotoMeasure | null> {
    const found = photo.measure ?? (await this.boxOf(photo));
    if (!found) return null;
    return {
      galleryImageId: photo.id,
      box: found.box,
      background: found.background,
      quantity: canonicalQuantity(photo.quantity),
      packageType: packageTypeOf(photo.packageType),
    };
  }

  private async boxOf(photo: GalleryPhotoRecord): Promise<ProductBox | null> {
    const input = await this.files.open(photo.url);
    const found = input === null ? null : await productBoxOf(input);
    return found ? this.photos.keep(photo.id, found) : null;
  }
}
