import { SpotRuleError } from './spot-errors';
import { assertBeatsSpeakable } from './spot-beats';
import { assertOfferCount, minOffersOf } from './spot-document.builder';
import { SpotDocument } from './spot-document';
import { assertTierAndMode } from './spot-planner';
import { assertInitialWindowCoversCharacter, assertRegionFree } from './spot-region-guard';

/**
 * Regras do `prepare` que NÃO precisam do áudio medido, na ordem do design 10 e ANTES de
 * qualquer chamada paga: Bíblia/voz → cobertura confirmada → região livre → contagem de
 * ofertas → beats falaveis (preço legível, sem preço no texto livre) → tier/modo.
 * (O preflight de render é do service; a duração é checada depois do TTS medido.)
 */
export function assertDocumentPreparable(document: SpotDocument, offersMax: number): void {
  if (!document.character.voiceId) {
    throw new SpotRuleError('BIBLE_NOT_APPROVED', 'O personagem ainda não tem voz definida.', {
      kitId: document.character.kitId,
    });
  }
  if (document.coverage.status !== 'confirmed') {
    throw new SpotRuleError(
      'SPOT_COVERAGE_REQUIRED',
      'Marque na arte o que não pode ser coberto (preço, nome, foto, logo e texto) antes de preparar o vídeo.',
    );
  }
  assertRegionFree({
    region: document.region,
    coverage: document.coverage.regions,
    art: document.art,
    beats: document.beats,
    mode: document.mode,
  });
  // a janela inicial precisa cobrir o personagem da arte (B8, D53); sem caixa detectada não bloqueia
  assertInitialWindowCoversCharacter(document);
  assertOfferCount(
    document.beats.filter((b) => b.kind === 'offer').length,
    offersMax,
    minOffersOf(document.art),
  );
  assertBeatsSpeakable(document.beats);
  assertTierAndMode({
    tier: document.tier,
    origin: document.character.origin,
    mode: document.mode,
  });
}
