import { computeContentHash } from '../../domain/input-hash';
import { isReadableProductName } from '../../domain/mc-piece';
import { parsePreco } from '../../domain/mc-preco-extenso';
import { SpotRuleError } from './spot-errors';
import type { SpotPieceFormat } from './spot-piece-layout';

/** Versão do desenho da peça por código (sobe quando a tipografia/pixels mudam; entra no hash). */
export const SPOT_PIECE_RENDERER_VERSION = 1;

export const SPOT_PIECE_NAME_MAX = 60;
export const SPOT_PIECE_UNIT_MAX = 20;
/** Forma do preço digitado (400); a regra (> 0, legível) é do `normalizeTypedPrice` (422). */
export const SPOT_TYPED_PRICE_PATTERN = /^\d{1,4}([.,]\d{1,2})?$/;

/** Item digitado como chega (DTO já validou a forma). */
export interface SpotTypedItemInput {
  galleryImageId: string;
  name: string;
  price: string;
  unit?: string;
}

/** Item depois da normalização: preço "24,90", unidade `null` quando ausente. */
export interface SpotTypedItem {
  galleryImageId: string;
  name: string;
  price: string;
  unit: string | null;
}

export interface SpotPieceItem extends SpotTypedItem {
  imageUrl: string;
}

export interface SpotPieceClient {
  id: string;
  name: string;
  logoUrl: string;
}

/** Descritor normalizado que gera a imagem (e é gravado no asset). */
export interface SpotPieceDescriptor {
  layoutVersion: 1;
  background: { type: 'solid'; color: string };
  format: SpotPieceFormat;
  client: SpotPieceClient | null;
  items: SpotPieceItem[];
}

/** "24.9" | "24,9" | "24" → "24,90"; `null` para zero (a regra decide a recusa). */
export function normalizeTypedPrice(raw: string): string | null {
  const text = (raw ?? '').trim();
  if (!SPOT_TYPED_PRICE_PATTERN.test(text)) return null;
  const parsed = parsePreco(text.replace('.', ','));
  if (!parsed || parsed.reais * 100 + parsed.centavos <= 0) return null;
  return `${parsed.reais},${String(parsed.centavos).padStart(2, '0')}`;
}

/** Regras do item digitado (422): nome legível e preço > 0. `itemIndex` é 0-based. */
export function normalizeTypedItem(item: SpotTypedItemInput, itemIndex: number): SpotTypedItem {
  const name = (item.name ?? '').trim();
  if (!isReadableProductName(name)) {
    throw new SpotRuleError(
      'SPOT_OFFER_NAME_UNREADABLE',
      `O item ${itemIndex + 1} precisa de um nome legível (não arquivo nem código).`,
      { itemIndex },
    );
  }
  const price = normalizeTypedPrice(item.price);
  if (!price) {
    throw new SpotRuleError(
      'SPOT_OFFER_PRICE_UNREADABLE',
      `O preço do item ${itemIndex + 1} não é válido. Use um valor maior que zero, como 24,90.`,
      { itemIndex },
    );
  }
  return {
    galleryImageId: item.galleryImageId,
    name,
    price,
    unit: item.unit?.trim() || null,
  };
}

/** Normaliza todos na ordem (menor `itemIndex` falha primeiro). */
export function normalizeTypedItems(
  items: SpotTypedItemInput[],
  indexes: number[] = items.map((_, i) => i),
): SpotTypedItem[] {
  return items.map((item, position) => normalizeTypedItem(item, indexes[position]));
}

/** '#a1b2c3' → '#A1B2C3'. */
export function normalizeColor(color: string): string {
  return color.trim().toUpperCase();
}

/** Chave de idempotência da montagem (design 5.3): mesmo descritor + mesmo renderizador = mesmo asset. */
export function descriptorHash(descriptor: SpotPieceDescriptor): string {
  return computeContentHash({
    layoutVersion: descriptor.layoutVersion,
    rendererVersion: SPOT_PIECE_RENDERER_VERSION,
    color: descriptor.background.color,
    format: descriptor.format,
    clientId: descriptor.client?.id ?? null,
    logoUrl: descriptor.client?.logoUrl ?? null,
    items: descriptor.items.map((item) => ({
      galleryImageId: item.galleryImageId,
      imageUrl: item.imageUrl,
      name: item.name,
      price: item.price,
      unit: item.unit,
    })),
  });
}
