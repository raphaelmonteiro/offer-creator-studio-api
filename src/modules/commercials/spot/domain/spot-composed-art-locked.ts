import { SpotRuleError } from './spot-errors';
import type { SpotDocument } from './spot-document';

/** 422 `SPOT_COMPOSED_ART_LOCKED`: as ofertas e a cobertura do spot composto nascem do descritor e só mudam editando a peça. */
export function composedArtLocked(field: 'offers' | 'coverage'): SpotRuleError {
  return new SpotRuleError(
    'SPOT_COMPOSED_ART_LOCKED',
    'As ofertas e a cobertura da peça composta não mudam aqui: edite a peça.',
    { field },
  );
}

/** O `PATCH draft` do spot composto não muda ofertas nem cobertura: elas nascem do descritor (422 `SPOT_COMPOSED_ART_LOCKED`). */
export function assertPatchKeepsComposedArt(
  document: SpotDocument,
  patch: { products?: unknown; coverage?: unknown },
): void {
  if (document.art.kind !== 'composed') return;
  if (patch.products) throw composedArtLocked('offers');
  if (patch.coverage) throw composedArtLocked('coverage');
}

/**
 * Trocar a oferta pelo catálogo ou pelo texto (o `update_offer` de hoje) não vale no spot composto: a oferta é um card do
 * descritor e muda pela arte recapturada (`planComposedOffer`, `SpotComposedOfferService`). Guarda dos dois caminhos de hoje,
 * que o composto nunca deveria alcançar.
 */
export function assertOfferEditable(document: SpotDocument): void {
  if (document.art.kind === 'composed') throw composedArtLocked('offers');
}
