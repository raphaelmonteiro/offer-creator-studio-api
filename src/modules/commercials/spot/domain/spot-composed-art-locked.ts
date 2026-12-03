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

/** Trocar uma oferta (`update_offer`) não vale no spot composto: a oferta é um card do descritor. */
export function assertOfferEditable(document: SpotDocument): void {
  if (document.art.kind === 'composed') throw composedArtLocked('offers');
}
