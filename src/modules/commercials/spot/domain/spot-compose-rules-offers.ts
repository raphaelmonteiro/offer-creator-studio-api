import { isReadableProductName } from '../../domain/mc-piece';
import { parsePreco } from '../../domain/mc-preco-extenso';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeCard, SpotComposeDescriptor } from './spot-compose-descriptor';
import type { SpotComposeDocumentRule } from './spot-compose-rule-context';
import { SpotRuleError } from './spot-errors';
import { normalizeTypedPrice } from './spot-piece-descriptor';

type PriceField = 'price' | 'originalPrice';

function centsOf(price: string): number {
  const { reais, centavos } = parsePreco(price);
  return reais * 100 + centavos;
}

/** Cada card de cada bloco de ofertas, com o id do bloco, na ordem do descritor. */
function eachCard(
  descriptor: SpotComposeDescriptor,
  visit: (card: SpotComposeCard, blockId: string) => void,
): void {
  for (const block of composeBlocksOf(descriptor, 'offers')) {
    for (const card of block.cards) visit(card, block.id);
  }
}

function unreadablePrice(card: SpotComposeCard, blockId: string, field: PriceField): SpotRuleError {
  return new SpotRuleError(
    'SPOT_OFFER_PRICE_UNREADABLE',
    `O preço de "${card.name}" não é válido. Use um valor maior que zero, como 24,90.`,
    { blockId, cardId: card.id, field },
  );
}

/** Preço "por" e preço "de" (quando existe) precisam ser um valor maior que zero (422). */
export const offerPriceRule: SpotComposeDocumentRule = (descriptor) => {
  eachCard(descriptor, (card, blockId) => {
    if (normalizeTypedPrice(card.price) === null) throw unreadablePrice(card, blockId, 'price');
    if (card.originalPrice !== null && normalizeTypedPrice(card.originalPrice) === null) {
      throw unreadablePrice(card, blockId, 'originalPrice');
    }
  });
};

/** O nome do card é um nome de produto legível, não arquivo nem código (422). */
export const offerNameRule: SpotComposeDocumentRule = (descriptor) => {
  eachCard(descriptor, (card, blockId) => {
    if (isReadableProductName(card.name)) return;
    throw new SpotRuleError(
      'SPOT_OFFER_NAME_UNREADABLE',
      'Um card está sem nome. Escreva o nome do produto.',
      { blockId, cardId: card.id, field: 'name' },
    );
  });
};

/** O preço "de" é maior que o preço "por" (422); com um dos dois ilegível a regra do preço já recusou. */
export const originalPriceRule: SpotComposeDocumentRule = (descriptor) => {
  eachCard(descriptor, (card, blockId) => {
    if (card.originalPrice === null || centsOf(card.originalPrice) > centsOf(card.price)) return;
    throw new SpotRuleError(
      'SPOT_COMPOSE_ORIGINAL_PRICE_INVALID',
      `O preço "de" de "${card.name}" tem de ser maior que o preço "por".`,
      { blockId, cardId: card.id, field: 'originalPrice' },
    );
  });
};
