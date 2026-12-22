import { isUUID } from 'class-validator';
import type { FractionBox, ProductBackground, ProductBox } from '../../../shared/image/product-box';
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

/** As chaves de cada objeto, em ordem alfabética. */
const MEASURE_KEYS = ['background', 'box', 'galleryImageId', 'packageType', 'quantity'];
const BOX_KEYS = ['h', 'w', 'x', 'y'];
const QUANTITY_KEYS = ['unit', 'value'];
const UNITS: readonly CanonicalUnit[] = ['g', 'ml', 'un', 'm'];
const BACKGROUNDS: readonly ProductBackground[] = ['transparent', 'plain', 'scene'];
/** A folga da conta em ponto flutuante. */
const TOLERANCE = 1e-6;

export function packageTypeOf(value: unknown): PhotoPackageType | null {
  const parsed = PackageTypeSchema.safeParse(value);
  return parsed.success && parsed.data !== 'desconhecido' ? parsed.data : null;
}

/** O objeto, se ele tem exatamente essas chaves. */
function fieldsOf(value: unknown, keys: string[]): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return Object.keys(value).sort().join() === keys.join()
    ? (value as Record<string, unknown>)
    : null;
}

/** De 0 a 1, com até 4 casas. */
const isFraction = (value: unknown): value is number =>
  typeof value === 'number' &&
  value >= 0 &&
  value <= 1 &&
  Math.abs(value * 10_000 - Math.round(value * 10_000)) < TOLERANCE;

/** Uma caixa com área, dentro do arquivo. */
function boxOf(value: unknown): FractionBox | null {
  const fields = fieldsOf(value, BOX_KEYS);
  if (!fields || !Object.values(fields).every(isFraction)) return null;
  const box = fields as unknown as FractionBox;
  const inside = box.x + box.w <= 1 + TOLERANCE && box.y + box.h <= 1 + TOLERANCE;
  return box.w > 0 && box.h > 0 && inside ? box : null;
}

/** Em foto de cena a caixa é o arquivo inteiro. */
function isBoxOfGround(box: FractionBox | null, background: unknown): boolean {
  if (!box || !(BACKGROUNDS as readonly unknown[]).includes(background)) return false;
  return background !== 'scene' || (box.x === 0 && box.y === 0 && box.w === 1 && box.h === 1);
}

function isQuantity(value: unknown): boolean {
  if (value === null) return true;
  const fields = fieldsOf(value, QUANTITY_KEYS);
  if (!fields || !(UNITS as readonly unknown[]).includes(fields.unit)) return false;
  return typeof fields.value === 'number' && Number.isFinite(fields.value) && fields.value > 0;
}

/** O valor tem a forma `PhotoMeasure` do contrato, sem chave a mais nem a menos? */
export function isPhotoMeasure(value: unknown): value is PhotoMeasure {
  const fields = fieldsOf(value, MEASURE_KEYS);
  if (!fields) return false;
  const { galleryImageId, box, background, quantity, packageType } = fields;
  return (
    typeof galleryImageId === 'string' &&
    isUUID(galleryImageId) &&
    isBoxOfGround(boxOf(box), background) &&
    isQuantity(quantity) &&
    (packageType === null || packageTypeOf(packageType) !== null)
  );
}
