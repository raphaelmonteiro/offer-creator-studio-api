/**
 * Resumo do produto de uma foto da galeria, para o cartão e a lista da
 * Galeria de Produtos: nome, marca, quantidade, embalagem, EAN e categoria.
 *
 * Vem dos campos que a leitura da foto grava em `gallery_images.metadata`; o
 * que a leitura não tem sai do nome do arquivo, que segue o padrão
 * "Marca - produto peso.ext" na maior parte do acervo.
 */
export interface GalleryProductSummary {
  title: string;
  brand: string | null;
  quantity: string | null;
  packageType: string | null;
  ean: string | null;
  eanStatus: string | null;
  category: string | null;
}

/** Fatia de `metadata` que o resumo lê (montada no SQL de `GalleryProductInfoService`). */
export interface GalleryMetadataSlice {
  title?: unknown;
  brand?: unknown;
  quantity?: unknown;
  packageType?: unknown;
  ean?: unknown;
  eanStatus?: unknown;
  categoryPath?: unknown;
}

const FILENAME_BRAND_SEPARATOR = ' - ';

function textOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function quantityText(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const { value: amount, unit } = value as { value?: unknown; unit?: unknown };
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const unitText = textOf(unit);
  if (!unitText) return null;
  return `${String(amount).replace('.', ',')} ${unitText}`;
}

function categoryText(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const parts = value.map(textOf).filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' › ') : null;
}

/** "Quaker - aveia em flocos 165g.png" → marca "Quaker", resto "aveia em flocos 165g". */
export function splitProductFilename(filename: string): { brand: string | null; rest: string } {
  const base = filename.replace(/\.[a-z0-9]+$/i, '').trim();
  const at = base.indexOf(FILENAME_BRAND_SEPARATOR);
  if (at <= 0) return { brand: null, rest: base };
  return {
    brand: base.slice(0, at).trim() || null,
    rest: base.slice(at + FILENAME_BRAND_SEPARATOR.length).trim() || base,
  };
}

export function productSummaryOf(
  filename: string,
  meta: GalleryMetadataSlice | null,
): GalleryProductSummary {
  const fromName = splitProductFilename(filename);
  const slice = meta ?? {};
  return {
    title: textOf(slice.title) ?? fromName.rest,
    brand: textOf(slice.brand) ?? fromName.brand,
    quantity: quantityText(slice.quantity),
    packageType: textOf(slice.packageType),
    ean: textOf(slice.ean),
    eanStatus: textOf(slice.eanStatus),
    category: categoryText(slice.categoryPath),
  };
}
