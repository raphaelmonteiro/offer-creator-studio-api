import { randomUUID } from 'crypto';
import { SpotRuleError } from './spot-errors';
import {
  assertOfferCount,
  buildCoverage,
  buildOfferBeats,
  freeTextBeat,
  SpotCoverageInput,
} from './spot-document.builder';
import { SpotBeat, SpotBox, SpotCatalogProduct, SpotDocument, SpotPreset } from './spot-document';
import { assertTierAndMode } from './spot-planner';
import { assertRegionFree } from './spot-region-guard';

/** O que o `PATCH draft` pode mudar (design 7.4). Ausente = não mexe. Texto vazio remove abertura/fechamento. */
export interface SpotDraftPatch {
  tier?: SpotDocument['tier'];
  mode?: SpotDocument['mode'];
  contextSource?: SpotDocument['contextSource'];
  region?: SpotBox;
  /** Produtos já lidos do catálogo, na ordem falada. */
  products?: SpotCatalogProduct[];
  opening?: string;
  closing?: string;
  preset?: SpotPreset;
  coverage?: SpotCoverageInput;
  finish?: {
    vignette?: boolean;
    backgroundPreset?: 'none' | 'chroma_default';
    channel?: 'instagram' | 'whatsapp';
  };
}

function freeBeat(document: SpotDocument, kind: 'opening' | 'closing'): SpotBeat | undefined {
  return document.beats.find((b) => b.kind === kind);
}

function nextFreeBeat(
  document: SpotDocument,
  kind: 'opening' | 'closing',
  text: string | undefined,
): SpotBeat | null {
  if (text === undefined) return freeBeat(document, kind) ?? null;
  const previous = freeBeat(document, kind);
  const beat = freeTextBeat(kind, text);
  // mesmo id enquanto o beat existir: o TTS em cache segue o texto, não o id
  return beat && previous ? { ...beat, id: previous.id } : beat;
}

/** Beats na ordem falada; ofertas existentes mantêm o id (e o catálogo é relido). */
function nextBeats(document: SpotDocument, patch: SpotDraftPatch): SpotBeat[] {
  const offers = patch.products
    ? buildOfferBeats(patch.products, (productId) => {
        const same = document.beats.find((b) => b.kind === 'offer' && b.productId === productId);
        return same ? same.id : randomUUID();
      })
    : document.beats.filter((b) => b.kind === 'offer');
  const opening = nextFreeBeat(document, 'opening', patch.opening);
  const closing = nextFreeBeat(document, 'closing', patch.closing);
  return [...(opening ? [opening] : []), ...offers, ...(closing ? [closing] : [])];
}

/** Liga os blocos cobertos aos beats novos (por produto); bloco de oferta removida fica sem oferta. */
function remapCoverage(
  document: SpotDocument,
  beats: SpotBeat[],
): SpotDocument['coverage']['regions'] {
  const productOf = new Map(
    document.beats.flatMap((b) => (b.kind === 'offer' ? [[b.id, b.productId] as const] : [])),
  );
  const idOf = new Map(
    beats.flatMap((b) => (b.kind === 'offer' ? [[b.productId, b.id] as const] : [])),
  );
  return document.coverage.regions.map((r) => {
    const product = r.offerBeatId ? productOf.get(r.offerBeatId) : undefined;
    return { ...r, offerBeatId: product ? (idOf.get(product) ?? null) : null };
  });
}

function nextCoverage(
  document: SpotDocument,
  patch: SpotDraftPatch,
  beats: SpotBeat[],
): SpotDocument['coverage'] {
  if (patch.coverage) {
    const built = buildCoverage(patch.coverage, beats, document.art.kind === 'chroma');
    return document.coverage.characterBox === undefined
      ? built
      : { ...built, characterBox: document.coverage.characterBox };
  }
  return { ...document.coverage, regions: remapCoverage(document, beats) };
}

function nextFinish(document: SpotDocument, patch: SpotDraftPatch): SpotDocument['finish'] {
  const finish = { ...document.finish, ...patch.finish };
  if (finish.backgroundPreset === 'chroma_default' && document.art.kind !== 'chroma') {
    throw new SpotRuleError(
      'SPOT_FINISH_INVALID',
      'O efeito de fundo só vale para arte criada no Chroma.',
      { field: 'finish.backgroundPreset' },
    );
  }
  return finish;
}

/**
 * Aplica o `PATCH draft` ao documento (puro). Revalida TUDO o que a mudança pode afetar, antes
 * de qualquer gasto: contagem de ofertas, texto sem preço, tier/modo contra o motor e a região do
 * personagem contra os blocos cobertos (região ∩ cobertas = ∅, folga de 4 px).
 */
export function applyDraftPatch(
  document: SpotDocument,
  patch: SpotDraftPatch,
  offersMax: number,
): SpotDocument {
  const beats = nextBeats(document, patch);
  assertOfferCount(beats.filter((b) => b.kind === 'offer').length, offersMax);
  const next: SpotDocument = {
    ...document,
    tier: patch.tier ?? document.tier,
    mode: patch.mode ?? document.mode,
    contextSource: patch.contextSource ?? document.contextSource,
    region: patch.region ?? document.region,
    beats,
    coverage: nextCoverage(document, patch, beats),
    plan: { ...document.plan, preset: patch.preset ?? document.plan.preset },
    finish: nextFinish(document, patch),
  };
  assertTierAndMode({ tier: next.tier, origin: next.character.origin, mode: next.mode });
  assertRegionFree({
    region: next.region,
    coverage: next.coverage.regions,
    art: next.art,
    beats: next.beats,
    mode: next.mode,
  });
  return next;
}
