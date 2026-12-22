import type { ProductBox } from '../../../shared/image/product-box';
import type { CanonicalUnit } from '../../ai/ean/gtin.util';
import { PackageType, PackageTypeSchema } from '../../ai/metadata/product-metadata.schema';

/**
 * A medida da foto de um item (change 71): a caixa do produto e o fundo (`ProductBox`), mais a quantidade e a embalagem
 * lidas da Galeria. É a forma que o servidor devolve em `POST /flyer-pro/photo-measures` e guarda em `imageMeasure`.
 */

/** "Desconhecido" da Galeria vale como sem embalagem (`null`). */
export type PhotoPackageType = Exclude<PackageType, 'desconhecido'>;

/** Na unidade canônica: quilo e litro chegam já convertidos em grama e mililitro. */
export interface PhotoQuantity {
  value: number;
  unit: CanonicalUnit;
}

export interface PhotoMeasure extends ProductBox {
  /** A foto medida: medida de outra foto não vale no desenho. */
  galleryImageId: string;
  quantity: PhotoQuantity | null;
  packageType: PhotoPackageType | null;
}

export function packageTypeOf(value: unknown): PhotoPackageType | null {
  const parsed = PackageTypeSchema.safeParse(value);
  return parsed.success && parsed.data !== 'desconhecido' ? parsed.data : null;
}
