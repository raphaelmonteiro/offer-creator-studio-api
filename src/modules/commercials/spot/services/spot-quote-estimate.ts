import { HttpException, HttpStatus } from '@nestjs/common';
import { beatTtsText } from '../domain/spot-beats';
import { SpotCompiled } from '../domain/spot-compiled';
import {
  buildOfferBeat,
  buildTypedOfferBeat,
  SpotBeat,
  SpotCatalogProduct,
  SpotDocument,
  SpotTypedOfferBeat,
} from '../domain/spot-document';
import { normalizeTypedItem } from '../domain/spot-piece-descriptor';
import { SpotRuleError } from '../domain/spot-errors';
import { SpotOperationParams } from '../domain/spot-operation-params';
import {
  buildQuoteEstimate,
  estimateScriptMs,
  QuoteCostInput,
  QuoteEstimate,
  roundCost,
} from '../domain/spot-quote';
import { isRegionScaleCompatible } from '../domain/spot-region';
import { assertRegionFree, assertWindowCoversInitial } from '../domain/spot-region-guard';
import { freeTextBeat } from '../domain/spot-document.builder';
import { assertOfferEditable } from '../domain/spot-composed-art-locked';
import { updateOfferInDocument } from '../domain/spot-operations';

/** Catálogo (injetado para o teste não precisar de banco): produto por id ou erro 422 já traduzido. */
export type ProductLookup = (productId: string) => Promise<SpotCatalogProduct>;

/** Catálogo real como `ProductLookup`: produto que sumiu vira 422 `SPOT_OFFER_PRODUCT_NOT_FOUND`. */
export function catalogLookup(products: { findOne(id: string): Promise<unknown> }): ProductLookup {
  return async (productId) => {
    try {
      return (await products.findOne(productId)) as SpotCatalogProduct;
    } catch {
      throw new SpotRuleError(
        'SPOT_OFFER_PRODUCT_NOT_FOUND',
        'O produto escolhido não existe mais no catálogo.',
        { productId },
      );
    }
  };
}

export interface EstimateContext {
  document: SpotDocument;
  /** Região da versão 1 (a que gerou o `start_image`); sem ela vale a região da versão base. */
  initialRegion?: SpotDocument['region'];
  compiled: SpotCompiled;
  params: SpotOperationParams;
  products: ProductLookup;
}

const notFoundOffer = () =>
  new HttpException(
    { code: 'SPOT_OFFER_NOT_FOUND', message: 'Esta oferta não faz parte do vídeo.' },
    HttpStatus.NOT_FOUND,
  );

const invalidParams = (message: string) =>
  new HttpException({ code: 'VALIDATION_ERROR', message }, HttpStatus.BAD_REQUEST);

/**
 * `update_offer` de item digitado: nome/preço/unidade novos (os ausentes ficam como estão), com as
 * mesmas regras do item novo. "Nada a mudar" olha nome e preço; a unidade sozinha não conta.
 */
function replacementTypedOffer(
  ctx: EstimateContext,
  old: SpotTypedOfferBeat,
  params: Extract<SpotOperationParams, { operation: 'update_offer' }>,
): { old: SpotBeat; next: SpotBeat } {
  if (params.productId) {
    throw invalidParams('productId: esta oferta é digitada; informe nome, preço e unidade.');
  }
  const itemIndex = ctx.document.beats.filter((b) => b.kind === 'offer').indexOf(old);
  const item = normalizeTypedItem(
    {
      galleryImageId: old.galleryImageId,
      name: params.name ?? old.snapshot.name,
      price: params.price ?? old.snapshot.price,
      unit: params.unit === undefined ? (old.snapshot.unit ?? undefined) : params.unit,
    },
    itemIndex,
  );
  if (item.name === old.snapshot.name && item.price === old.snapshot.price) {
    throw new SpotRuleError('SPOT_OFFER_UNCHANGED', 'Esta oferta já está com esse nome e preço.', {
      offerBeatId: old.id,
      source: 'typed',
    });
  }
  const imageUrl = old.snapshot.imageUrl as string;
  return { old, next: buildTypedOfferBeat(old.id, { ...item, imageUrl }) };
}

/** Oferta nova de `update_offer`: re-lê o catálogo (ou o produto trocado) e recusa o que não mudou. */
export async function replacementOffer(
  ctx: EstimateContext,
  params: Extract<SpotOperationParams, { operation: 'update_offer' }>,
): Promise<{ old: SpotBeat; next: SpotBeat }> {
  const old = ctx.document.beats.find((b) => b.kind === 'offer' && b.id === params.offerBeatId);
  if (!old || old.kind !== 'offer') throw notFoundOffer();
  if (old.source === 'typed') return replacementTypedOffer(ctx, old, params);
  if (params.name !== undefined || params.price !== undefined || params.unit !== undefined) {
    throw invalidParams('name, price e unit: só valem para oferta digitada.');
  }
  const product = await ctx.products(params.productId ?? old.productId);
  const next = buildOfferBeat(old.id, product);
  if (!next || next.kind !== 'offer') {
    throw new SpotRuleError(
      'SPOT_OFFER_PRICE_UNREADABLE',
      'O preço deste produto não pôde ser lido do catálogo. Corrija o produto.',
      { productId: product.id },
    );
  }
  const same =
    next.productId === old.productId &&
    next.snapshot.name === old.snapshot.name &&
    next.snapshot.price === old.snapshot.price &&
    next.snapshot.imageUrl === old.snapshot.imageUrl;
  if (same) {
    throw new SpotRuleError(
      'SPOT_OFFER_UNCHANGED',
      'Esta oferta já está igual ao catálogo. Mude o produto antes de pedir de novo.',
      { productId: product.id, source: 'catalog' },
    );
  }
  return { old, next };
}

/** Produto trocado (catálogo) ou nome trocado (digitado): redesenha também o nome e a foto do cartão. */
export function offerIdentityChanged(old: SpotBeat, next: SpotBeat): boolean {
  if (old.kind !== 'offer' || next.kind !== 'offer') return false;
  if (old.source === 'typed') return old.snapshot.name !== next.snapshot.name;
  return old.productId !== next.productId;
}

export function beatDurationMs(compiled: SpotCompiled, beatId: string): number | null {
  return compiled.beats.find((b) => b.beatId === beatId)?.durationMs ?? null;
}

/** Texto novo de abertura/fechamento (guarda de preço) e a duração que ele ocupava antes. */
function scriptEdits(
  ctx: EstimateContext,
  params: Extract<SpotOperationParams, { operation: 'edit_script' }>,
): Array<{ oldDurationMs: number | null; newText: string }> {
  const out: Array<{ oldDurationMs: number | null; newText: string }> = [];
  for (const field of ['opening', 'closing'] as const) {
    const beat = freeTextBeat(field, params[field]);
    if (!beat || beat.kind === 'offer') continue;
    const old = ctx.document.beats.find((b) => b.kind === field);
    out.push({
      oldDurationMs: old ? beatDurationMs(ctx.compiled, old.id) : null,
      newText: beatTtsText(beat, ctx.document.character.lexicon),
    });
  }
  return out;
}

/** Regiões do `set_region`: livre dos blocos cobertos e compatível com a tomada escolhida (D10). */
export function checkNewRegion(
  document: SpotDocument,
  params: Extract<SpotOperationParams, { operation: 'set_region' }>,
  initialRegion: SpotDocument['region'] = document.region,
): void {
  assertRegionFree({
    region: params.region,
    coverage: document.coverage.regions,
    art: document.art,
    beats: document.beats,
  });
  assertWindowCoversInitial(document, params.region, initialRegion);
  if (!isRegionScaleCompatible(document.region, params.region, document.art)) {
    throw new SpotRuleError(
      'SPOT_REGION_ASPECT_CHANGED',
      'Para mudar a forma da janela é preciso gerar de novo. Mantenha a proporção ao redimensionar.',
      { original: document.region, requested: params.region },
    );
  }
}

/**
 * Custo cotado de uma operação sobre a versão base (design 11.1): o que é refeito, em US$, vira
 * créditos UMA vez. `update_offer` cobra TTS do beat + STT + o clipe NOVO (N=2), nunca "só o
 * preço"; `set_region` só remonta (0 crédito). Recusas de regra são 422 antes de qualquer gasto.
 */
export async function estimateOperation(ctx: EstimateContext): Promise<QuoteEstimate> {
  const { document, compiled, params } = ctx;
  const base: Omit<QuoteCostInput, 'round'> = {
    operation: params.operation,
    tier: document.tier,
    speechChars: 0,
    sttAudioMs: compiled.totalMs,
  };
  if (params.operation === 'set_region') {
    checkNewRegion(document, params, ctx.initialRegion);
    return buildQuoteEstimate({ ...base, round: null });
  }
  assertRegionFree({
    region: document.region,
    coverage: document.coverage.regions,
    art: document.art,
    beats: document.beats,
    mode: document.mode,
  });
  let audioMs = compiled.totalMs;
  let speechChars = 0;
  if (params.operation === 'update_offer') {
    assertOfferEditable(document);
    const { old, next } = await replacementOffer(ctx, params);
    // recusa já na cotação (422) quando não há região da oferta para redesenhar
    if (document.art.kind !== 'generated') {
      updateOfferInDocument(document, {
        offerBeatId: old.id,
        next,
        productChanged: offerIdentityChanged(old, next),
      });
    }
    const text = beatTtsText(next, document.character.lexicon);
    speechChars = text.length;
    audioMs = estimateScriptMs({
      totalMs: compiled.totalMs,
      edits: [{ oldDurationMs: beatDurationMs(compiled, old.id), newText: text }],
    });
  } else if (params.operation === 'edit_script') {
    const edits = scriptEdits(ctx, params);
    speechChars = edits.reduce((sum, e) => sum + e.newText.length, 0);
    audioMs = estimateScriptMs({ totalMs: compiled.totalMs, edits });
  }
  const round = roundCost({ document, audioMs });
  return buildQuoteEstimate({ ...base, round, speechChars, sttAudioMs: audioMs });
}
