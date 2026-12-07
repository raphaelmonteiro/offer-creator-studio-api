import { formatOfferPrice } from '../../domain/mc-art-offers';
import type { McAspectRatio, McSourceArtKind } from '../../domain/mc-types';
import type { McVoiceDeliveryOverride } from '../../domain/mc-voice-delivery';
import { offerSpokenText } from './spot-beats';
import type { SpotComposedArt } from './spot-composed-art';

/** Versão atual do documento do spot (`mc_spot_versions.schemaVersion`). Migração: `spot-document.migrations.ts`. */
export const SPOT_DOCUMENT_SCHEMA_VERSION = 3;

/** Qualidades do vídeo (o tipo é `SpotTier`, de `entities/mc-spot.entity.ts`). */
export const SPOT_TIERS = ['economico', 'premium'] as const;

export const SPOT_PRESETS = ['apresenta', 'aponta', 'comemora'] as const;
export type SpotPreset = (typeof SPOT_PRESETS)[number];

export const SPOT_COVERAGE_KINDS = ['price', 'name', 'photo', 'logo', 'text'] as const;
export type SpotCoverageKind = (typeof SPOT_COVERAGE_KINDS)[number];

/** Fração (0..1) DA ARTE, origem no canto superior esquerdo. */
export interface SpotBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpotTextStyle {
  fontFamily: string;
  weight: 400 | 500 | 700 | 900;
  colorHex: string;
  bgHex: string;
  align: 'left' | 'center' | 'right';
}

export interface SpotCoverageRegion {
  id: string;
  kind: SpotCoverageKind;
  box: SpotBox;
  /** Liga price/name/photo ao beat da oferta (destaque e `update_offer`). */
  offerBeatId: string | null;
  layer: { source: 'art_pixels' | 'text' | 'image'; textStyle?: SpotTextStyle };
}

export interface SpotOfferSnapshot {
  name: string;
  /** "24,90" */
  price: string;
  originalPrice: string | null;
  unit: string | null;
  imageUrl: string | null;
}

export interface SpotCatalogOfferBeat {
  id: string;
  kind: 'offer';
  source: 'catalog';
  productId: string;
  snapshot: SpotOfferSnapshot;
  /** Derivado do catálogo (`nome, preço por extenso`); NÃO editável. */
  spoken: string;
}

/** Item da galeria com nome/preço digitados (peça montada ou arte enviada); `spoken` derivado, unidade nunca falada. */
export interface SpotTypedOfferBeat {
  id: string;
  kind: 'offer';
  source: 'typed';
  productId: null;
  galleryImageId: string;
  snapshot: SpotOfferSnapshot;
  spoken: string;
}

export type SpotOfferBeat = SpotCatalogOfferBeat | SpotTypedOfferBeat;

export type SpotBeat = { id: string; kind: 'opening' | 'closing'; text: string } | SpotOfferBeat;

/** O que é preciso para REGERAR a arte montada (D58); nome/preço/foto vivem nos beats. */
export interface SpotPieceRef {
  layoutVersion: 1;
  background: { type: 'solid'; color: string };
  format: '4:5' | '9:16';
  client: { id: string; name: string; logoUrl: string } | null;
  /** Ids dos beats de oferta, na ordem da grade. */
  itemBeatIds: string[];
}

export interface SpotDocument {
  schemaVersion: 3;
  art: {
    kind: 'upload' | 'chroma' | 'generated' | 'composed';
    assetId: string;
    sourceArt: {
      kind: McSourceArtKind;
      id: string;
      pageIndex: number;
      snapshotHash: string;
    } | null;
    widthPx: number;
    heightPx: number;
    aspectRatio: McAspectRatio;
    hash: string;
    /** Só quando `kind === 'generated'`. */
    piece?: SpotPieceRef;
    /** Só quando `kind === 'composed'` (peça do modo "Compor a peça", change 56; preenchido pela 62). */
    composed?: SpotComposedArt;
  };
  character: {
    kitId: string;
    bibleVersion: number;
    bibleVersionId: string;
    masterViewAssetId: string;
    voiceId: string;
    voiceDelivery: McVoiceDeliveryOverride | null;
    lexicon: Array<{ term: string; say: string }>;
    subject: string;
    origin: 'mascot' | 'logo';
  };
  tier: 'economico' | 'premium';
  mode: 'over_art' | 'full_frame';
  contextSource: 'art_as_is' | 'composite';
  region: SpotBox;
  coverage: {
    status: 'confirmed' | 'pending';
    source: 'layout' | 'operator' | 'detected';
    regions: SpotCoverageRegion[];
    /**
     * Caixa do personagem já desenhado na arte (`art_as_is`), gravada por `coverage/detect` (D53).
     * `undefined` = a detecção não rodou; `null` = rodou e não viu personagem.
     */
    characterBox?: SpotBox | null;
  };
  beats: SpotBeat[];
  /** 2 nas versões gravadas antes da tomada única por rodada. */
  plan: { preset: SpotPreset; candidatesPerRound: 1 | 2 };
  /** Primitiva "momento de cobertura": existe para o degrau 2 não migrar o documento; sem uso na fase 1. */
  coverageMoments: [];
  finish: {
    vignette: boolean;
    backgroundPreset: 'none' | 'chroma_default';
    channel: 'instagram' | 'whatsapp' | null;
    music: false;
    captions: false;
  };
}

/** Produto do catálogo (campos que o spot congela). */
export interface SpotCatalogProduct {
  id: string;
  name: string;
  price: number | string;
  originalPrice?: number | string | null;
  unit?: string | null;
  imageUrl?: string | null;
}

/** Preço do catálogo → "24,90" (null quando ilegível: a criação recusa). */
export function catalogPrice(value: unknown): string | null {
  return formatOfferPrice(typeof value === 'string' ? Number(value) : value);
}

/** Beat de oferta pelo catálogo: o texto falado é derivado e não editável. */
export function buildOfferBeat(
  id: string,
  product: SpotCatalogProduct,
): SpotCatalogOfferBeat | null {
  const price = catalogPrice(product.price);
  if (!price) return null;
  const original = product.originalPrice == null ? null : catalogPrice(product.originalPrice);
  return {
    id,
    kind: 'offer',
    source: 'catalog',
    productId: product.id,
    snapshot: {
      name: product.name,
      price,
      originalPrice: original,
      unit: product.unit?.trim() || null,
      imageUrl: product.imageUrl ?? null,
    },
    spoken: offerSpokenText({ name: product.name, price }),
  };
}

/** Item digitado (foto da galeria + nome/preço) → beat de oferta; `spoken` derivado, unidade nunca falada. */
export function buildTypedOfferBeat(
  id: string,
  item: {
    galleryImageId: string;
    name: string;
    price: string;
    unit: string | null;
    imageUrl: string;
  },
): SpotTypedOfferBeat {
  return {
    id,
    kind: 'offer',
    source: 'typed',
    productId: null,
    galleryImageId: item.galleryImageId,
    snapshot: {
      name: item.name,
      price: item.price,
      originalPrice: null,
      unit: item.unit,
      imageUrl: item.imageUrl,
    },
    spoken: offerSpokenText({ name: item.name, price: item.price }),
  };
}
