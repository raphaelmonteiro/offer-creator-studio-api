import type { SpotBox } from './spot-document';

/** Faixas do cartão inteiro (D37): preço = 30 % de baixo; nome = a faixa logo acima (25 %). */
export const PRICE_STRIP = { from: 0.7, to: 1 } as const;
export const NAME_STRIP = { from: 0.45, to: 0.7 } as const;

/** A faixa `band` (frações da altura) do cartão `card`, na mesma largura. */
export function cardStrip(card: SpotBox, band: { from: number; to: number }): SpotBox {
  return {
    x: card.x,
    y: card.y + card.h * band.from,
    w: card.w,
    h: card.h * (band.to - band.from),
  };
}
