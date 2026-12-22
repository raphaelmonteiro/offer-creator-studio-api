import type { ProductBox } from '../../../shared/image/product-box';
import type { GalleryPhotoRecord } from '../../gallery/gallery-photo-measure.service';

/** A Galeria das fotos medidas, em memória (só testes). */

/** A foto em `/uploads/gallery/<file>`, lata de 350 ml, ainda sem medida. */
export const galleryPhotoRecord = (
  id: string,
  file: string,
  extra: Partial<GalleryPhotoRecord> = {},
): GalleryPhotoRecord => ({
  id,
  url: `/uploads/gallery/${file}`,
  quantity: { value: 350, unit: 'ml' },
  packageType: 'lata',
  measure: null,
  ...extra,
});

/** Com a mesma regra do SQL: a primeira medida guardada fica. */
export function fakeGalleryPhotos(rows: GalleryPhotoRecord[]) {
  const keep = jest.fn(async (id: string, measure: ProductBox) => {
    const row = rows.find((photo) => photo.id === id) as GalleryPhotoRecord;
    row.measure = row.measure ?? measure;
    return row.measure;
  });
  const findMany = jest.fn(async (ids: string[]) =>
    rows.filter((photo) => ids.includes(photo.id)).map((photo) => ({ ...photo })),
  );
  return { rows, keep, findMany };
}
