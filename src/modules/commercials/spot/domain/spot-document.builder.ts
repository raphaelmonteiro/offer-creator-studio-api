import { randomUUID } from 'crypto';
import { SpotRuleError } from './spot-errors';
import {
  buildOfferBeat,
  SPOT_DOCUMENT_SCHEMA_VERSION,
  SpotBeat,
  SpotBox,
  SpotCatalogProduct,
  SpotCoverageKind,
  SpotCoverageRegion,
  SpotDocument,
  SpotOfferBeat,
  SpotPieceRef,
  SpotPreset,
  SpotTextStyle,
} from './spot-document';
import { assertNoPriceInText } from './spot-script-guard';
import { suggestRegion, validateRegion } from './spot-region';
import type { McAspectRatio, McSourceArtKind } from '../../domain/mc-types';
import type { McVoiceDeliveryOverride } from '../../domain/mc-voice-delivery';

export interface BuildSpotDocumentInput {
  art: {
    assetId: string;
    widthPx: number;
    heightPx: number;
    aspectRatio: McAspectRatio;
    hash: string;
    source: { kind: McSourceArtKind; id: string; pageIndex: number; snapshotHash: string } | null;
    /** Peça montada (`art.kind = 'generated'`): `itemBeatIds` é preenchido aqui, na ordem dos beats. */
    piece?: Omit<SpotPieceRef, 'itemBeatIds'>;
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
  tier: SpotDocument['tier'];
  mode: SpotDocument['mode'];
  contextSource: SpotDocument['contextSource'];
  products: SpotCatalogProduct[];
  /** Beats de oferta já montados (catálogo e/ou digitados); quando presentes, valem no lugar de `products`. */
  offerBeats?: SpotOfferBeat[];
  opening?: string;
  closing?: string;
  preset: SpotPreset;
  region?: SpotBox;
  coverage?: Array<{
    kind: SpotCoverageKind;
    box: SpotBox;
    offerIndex?: number;
    textStyle?: SpotTextStyle;
  }>;
  finish?: {
    vignette?: boolean;
    backgroundPreset?: 'none' | 'chroma_default';
    channel?: 'instagram' | 'whatsapp';
  };
}

/** Texto livre (abertura/fechamento): sem preço (preço só pelo catálogo). Vazio vira ausente. */
export function freeTextBeat(
  field: 'opening' | 'closing',
  text: string | undefined,
): SpotBeat | null {
  const value = text?.trim();
  if (!value) return null;
  assertNoPriceInText(field, value);
  return { id: randomUUID(), kind: field, text: value };
}

/** `min`..`max` ofertas (regra, 422), antes de qualquer leitura de catálogo. O spot composto aceita nenhuma (`min` 0). */
export function assertOfferCount(count: number, max: number, min = 1): void {
  if (count >= min && count <= max) return;
  throw new SpotRuleError(
    'SPOT_OFFER_COUNT_INVALID',
    `Escolha de ${min} a ${max} ofertas para o vídeo.`,
    { count, min, max },
  );
}

/** O mínimo de ofertas do documento: o spot composto pode ser só personagem e fala. */
export const minOffersOf = (art: { kind?: string }): number => (art.kind === 'composed' ? 0 : 1);

/** Beats de oferta pelo catálogo (texto falado derivado); preço ilegível é recusa 422. */
export function buildOfferBeats(
  products: SpotCatalogProduct[],
  idFor: (productId: string) => string,
): SpotBeat[] {
  return products.map((product) => {
    const beat = buildOfferBeat(idFor(product.id), product);
    if (!beat) {
      throw new SpotRuleError(
        'SPOT_OFFER_PRODUCT_NOT_FOUND',
        'O produto escolhido está sem preço válido no catálogo.',
        { productId: product.id, reason: 'PRICE_UNREADABLE' },
      );
    }
    return beat;
  });
}

function buildBeats(input: BuildSpotDocumentInput): SpotBeat[] {
  const offers = input.offerBeats ?? buildOfferBeats(input.products, () => randomUUID());
  const opening = freeTextBeat('opening', input.opening);
  const closing = freeTextBeat('closing', input.closing);
  return [...(opening ? [opening] : []), ...offers, ...(closing ? [closing] : [])];
}

export type SpotCoverageInput = NonNullable<BuildSpotDocumentInput['coverage']>;

/** Cobertura do cliente (`offerIndex` = posição da oferta) → regiões do documento, ligadas aos beats. */
export function buildCoverage(
  items: SpotCoverageInput | undefined,
  beats: SpotBeat[],
  fromChromaArt: boolean,
): SpotDocument['coverage'] {
  const offerBeats = beats.filter((beat) => beat.kind === 'offer');
  const regions: SpotCoverageRegion[] = (items ?? []).map((item) => {
    if (item.offerIndex != null && !offerBeats[item.offerIndex]) {
      throw new SpotRuleError(
        'SPOT_COVERAGE_INVALID',
        'Um bloco da cobertura aponta para uma oferta que não existe.',
        { offerIndex: item.offerIndex },
      );
    }
    return {
      id: randomUUID(),
      kind: item.kind,
      box: item.box,
      offerBeatId: item.offerIndex == null ? null : offerBeats[item.offerIndex].id,
      layer: { source: 'art_pixels', ...(item.textStyle ? { textStyle: item.textStyle } : {}) },
    };
  });
  return {
    status: regions.length > 0 ? 'confirmed' : 'pending',
    source: fromChromaArt ? 'layout' : 'operator',
    regions,
  };
}

function artKind(art: BuildSpotDocumentInput['art']): SpotDocument['art']['kind'] {
  if (art.piece) return 'generated';
  return art.source ? 'chroma' : 'upload';
}

/** Quadro inteiro: a região do personagem em `full_frame` quando não há canto livre (O1). */
const FULL_FRAME_REGION: SpotBox = { x: 0, y: 0, w: 1, h: 1 };

function resolveRegion(input: BuildSpotDocumentInput, coverage: SpotDocument['coverage']): SpotBox {
  if (input.mode === 'full_frame') {
    // o clipe cobre o quadro e os blocos voltam por código: não há "área livre" a exigir
    return input.region ?? suggestRegion(coverage.regions, input.art) ?? FULL_FRAME_REGION;
  }
  if (!input.region) {
    const suggested = suggestRegion(coverage.regions, input.art);
    if (!suggested) {
      throw new SpotRuleError(
        'SPOT_REGION_INVALID',
        'Não há canto livre na arte para o personagem: escolha a posição manualmente.',
        { reason: 'NO_FREE_AREA' },
      );
    }
    return suggested;
  }
  const issues = validateRegion(input.region, coverage.regions, input.art);
  if (issues.length > 0) {
    throw new SpotRuleError('SPOT_REGION_INVALID', issues[0].message, {
      reason: issues[0].code,
      blocks: issues,
    });
  }
  return input.region;
}

/**
 * Monta o `SpotDocument` v1 de uma versão nova (design 4.4): beats pelo catálogo (texto
 * falado derivado), abertura/fechamento livres sem preço, cobertura (`pending` até o operador
 * confirmar, arte `upload`) e região validada ou sugerida. Pura; recusas são `SpotRuleError`.
 */
export function buildSpotDocument(input: BuildSpotDocumentInput): SpotDocument {
  if (input.finish?.backgroundPreset === 'chroma_default' && !input.art.source) {
    throw new SpotRuleError(
      'SPOT_FINISH_INVALID',
      'O efeito de fundo só vale para arte criada no Chroma.',
      { field: 'finish.backgroundPreset' },
    );
  }
  const beats = buildBeats(input);
  const coverage = buildCoverage(
    input.coverage,
    beats,
    Boolean(input.art.source || input.art.piece),
  );
  const region = resolveRegion(input, coverage);
  return {
    schemaVersion: SPOT_DOCUMENT_SCHEMA_VERSION,
    art: {
      kind: artKind(input.art),
      assetId: input.art.assetId,
      sourceArt: input.art.source,
      widthPx: input.art.widthPx,
      heightPx: input.art.heightPx,
      aspectRatio: input.art.aspectRatio,
      hash: input.art.hash,
      ...(input.art.piece
        ? {
            piece: {
              ...input.art.piece,
              itemBeatIds: beats.filter((b) => b.kind === 'offer').map((b) => b.id),
            },
          }
        : {}),
    },
    character: input.character,
    tier: input.tier,
    mode: input.mode,
    contextSource: input.contextSource,
    region,
    coverage,
    beats,
    plan: { preset: input.preset, candidatesPerRound: 1 },
    coverageMoments: [],
    finish: {
      vignette: input.finish?.vignette ?? false,
      backgroundPreset: input.finish?.backgroundPreset ?? 'none',
      channel: input.finish?.channel ?? null,
      music: false,
      captions: false,
    },
  };
}
