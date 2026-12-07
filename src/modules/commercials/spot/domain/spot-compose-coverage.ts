import { composeBlocksOf } from './spot-compose-blocks-of';
import { cardStrip, NAME_STRIP, PRICE_STRIP } from './spot-card-strips';
import type {
  SpotComposeCard,
  SpotComposeDescriptor,
  SpotComposeRect,
} from './spot-compose-descriptor';
import type { SpotCoverageRegion } from './spot-document';

const layer = { source: 'art_pixels' } as const;

/** A parte do retângulo que está dentro da peça (o logo e a imagem podem passar da borda). */
function insidePart({ x, y, w, h }: SpotComposeRect): SpotComposeRect {
  const left = Math.max(x, 0);
  const top = Math.max(y, 0);
  if (left === x && top === y && x + w <= 1 && y + h <= 1) return { x, y, w, h };
  return { x: left, y: top, w: Math.min(x + w, 1) - left, h: Math.min(y + h, 1) - top };
}

/** As três regiões do card inteiro: a foto no próprio `rect` e as faixas do nome e do preço (D37). O id é o do card + `:photo`, `:name` ou `:price`. */
function cardRegions(card: SpotComposeCard): SpotCoverageRegion[] {
  const offerBeatId = card.spokenOrder === null ? null : card.id;
  return [
    { id: `${card.id}:photo`, kind: 'photo', box: card.rect, offerBeatId, layer },
    {
      id: `${card.id}:name`,
      kind: 'name',
      box: cardStrip(card.rect, NAME_STRIP),
      offerBeatId,
      layer,
    },
    {
      id: `${card.id}:price`,
      kind: 'price',
      box: cardStrip(card.rect, PRICE_STRIP),
      offerBeatId,
      layer,
    },
  ];
}

/**
 * A cobertura do spot composto, derivada do descritor (D-10; pura): cada card do bloco de ofertas visível gera as três
 * regiões, o logo visível gera `logo`, a imagem importada gera `photo` e cada texto visível gera `text`. Bloco escondido e elemento escondido não cobrem.
 * Os ids são estáveis (o do elemento, ou o do card com o sufixo), e o `offerBeatId` é o id do card falado ou `null`
 * ("só na tela"): reordenar a fala não muda nenhum id.
 */
export function composeCoverageRegions(descriptor: SpotComposeDescriptor): SpotCoverageRegion[] {
  const elements = [
    ...composeBlocksOf(descriptor, 'header'),
    ...composeBlocksOf(descriptor, 'footer'),
  ]
    .filter((block) => block.visible)
    .flatMap((block) => block.elements.filter((element) => element.visible))
    .map(
      (element): SpotCoverageRegion => ({
        id: element.id,
        kind: element.kind === 'logo' ? 'logo' : element.kind === 'image' ? 'photo' : 'text',
        box: insidePart(element.rect),
        offerBeatId: null,
        layer,
      }),
    );
  const cards = composeBlocksOf(descriptor, 'offers')
    .filter((block) => block.visible)
    .flatMap((block) => block.cards.flatMap(cardRegions));
  return [...elements, ...cards];
}
