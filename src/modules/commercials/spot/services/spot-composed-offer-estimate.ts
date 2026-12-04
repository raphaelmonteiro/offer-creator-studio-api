import { beatTtsText } from '../domain/spot-beats';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotComposedOfferPlan } from '../domain/spot-composed-offer-plan';
import { SpotDocument } from '../domain/spot-document';
import {
  buildQuoteEstimate,
  estimateScriptMs,
  QuoteEstimate,
  roundCost,
} from '../domain/spot-quote';
import { assertRegionFree } from '../domain/spot-region-guard';
import { beatDurationMs } from './spot-quote-estimate';

/**
 * Custo cotado do `update_offer` do spot composto (D-19): card falado com a fala mudada cobra o mesmo que hoje (TTS do beat,
 * conferência por STT e o clipe novo com 2 tomadas); card "só na tela" e card falado que só mudou a unidade ou o preço
 * "de" não refazem som nem clipe e só remontam, 0 crédito. A região do personagem tem de seguir livre, como na cotação de hoje.
 */
export function estimateComposedOffer(args: {
  document: SpotDocument;
  compiled: SpotCompiled;
  plan: SpotComposedOfferPlan;
}): QuoteEstimate {
  const { document, compiled, plan } = args;
  assertRegionFree({
    region: document.region,
    coverage: document.coverage.regions,
    art: document.art,
    beats: document.beats,
    mode: document.mode,
  });
  const base = { operation: 'update_offer' as const, tier: document.tier };
  if (!plan.speechChanged) {
    return buildQuoteEstimate({
      ...base,
      speechChars: 0,
      sttAudioMs: compiled.totalMs,
      round: null,
    });
  }
  const text = beatTtsText(plan.beats.next, document.character.lexicon);
  const audioMs = estimateScriptMs({
    totalMs: compiled.totalMs,
    edits: [{ oldDurationMs: beatDurationMs(compiled, plan.beats.old.id), newText: text }],
  });
  const round = roundCost({ document: plan.document, audioMs });
  return buildQuoteEstimate({ ...base, speechChars: text.length, sttAudioMs: audioMs, round });
}
