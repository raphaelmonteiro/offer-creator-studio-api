import { precoPorExtenso } from '../../domain/mc-preco-extenso';
import { SpotRuleError } from './spot-errors';
import type { SpotBeat, SpotOfferSnapshot } from './spot-document';
import { findPriceInText } from './spot-script-guard';

/** Preço do catálogo no formato do documento ("24,90"). */
const READABLE_PRICE = /^\d{1,6},\d{2}$/;

/** Texto falado do beat de oferta (design 10.1): `Nome, por <preço por extenso>`; só o preço promocional. */
export function offerSpokenText(snapshot: Pick<SpotOfferSnapshot, 'name' | 'price'>): string {
  return `${snapshot.name.trim()}, por ${precoPorExtenso(snapshot.price)}`;
}

/**
 * Texto mostrado ao usuário para o beat. O de oferta é SEMPRE recalculado do catálogo congelado
 * (`snapshot`): o campo `spoken` do documento não é fonte de verdade e não há rota que o edite.
 */
export function beatSpokenText(beat: SpotBeat): string {
  return beat.kind === 'offer' ? offerSpokenText(beat.snapshot) : beat.text;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Léxico de pronúncia da Bíblia (design 6): troca `term` por `say` só no texto enviado ao TTS,
 * palavra inteira e sem diferenciar maiúsculas. O texto mostrado nunca é alterado.
 */
export function applyLexicon(text: string, lexicon: Array<{ term: string; say: string }>): string {
  let out = text;
  for (const { term, say } of lexicon) {
    if (!term.trim()) continue;
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(term.trim())}(?![\\p{L}\\p{N}])`,
      'giu',
    );
    out = out.replace(pattern, () => say);
  }
  return out;
}

/** Texto que o TTS pronuncia (com léxico); é também o que a conferência por STT compara. */
export function beatTtsText(beat: SpotBeat, lexicon: Array<{ term: string; say: string }>): string {
  return applyLexicon(beatSpokenText(beat), lexicon);
}

/**
 * Pré-condições dos beats antes de qualquer chamada paga: preço de oferta legível
 * (`SPOT_OFFER_PRICE_UNREADABLE`) e abertura/fechamento sem preço (`SPOT_TEXT_HAS_PRICE`).
 * Preço só entra pelo catálogo, nos beats de oferta.
 */
export function assertBeatsSpeakable(beats: SpotBeat[]): void {
  for (const beat of beats) {
    if (beat.kind === 'offer') {
      if (!READABLE_PRICE.test(beat.snapshot.price)) {
        throw new SpotRuleError(
          'SPOT_OFFER_PRICE_UNREADABLE',
          `O preço de "${beat.snapshot.name}" não pôde ser lido do catálogo. Corrija o produto.`,
          { productId: beat.productId },
        );
      }
      continue;
    }
    const match = findPriceInText(beat.text);
    if (match) {
      throw new SpotRuleError(
        'SPOT_TEXT_HAS_PRICE',
        'O preço só pode vir do catálogo: tire o valor do texto da abertura/fechamento.',
        { field: beat.kind, match },
      );
    }
  }
}
