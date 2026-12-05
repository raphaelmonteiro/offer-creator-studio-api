import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeCard, SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';
import { composedChangeInvalid, composedOfferUnchanged } from './spot-composed-recapture-errors';

/** Os campos de um card que "O preço mudou" pode trocar: nome, preço por, preço "de" e unidade (D-19). */
const EDITABLE_FIELDS = ['name', 'price', 'originalPrice', 'unit'] as const;

/** O card que a recaptura mudou e se ele é falado (`spokenOrder` com número) ou "só na tela". */
export interface SpotComposedCardChange {
  cardId: string;
  spoken: boolean;
}

const cardsOf = (descriptor: SpotComposeDescriptor): SpotComposeCard[] =>
  composeBlocksOf(descriptor, 'offers').flatMap((block) => block.cards);

const editableChanged = (before: SpotComposeCard, after: SpotComposeCard): boolean =>
  EDITABLE_FIELDS.some((field) => before[field] !== after[field]);

/** O `next` com os quatro campos editáveis de cada card que já existia trocados pelos do atual: o que sobra de diferença não é permitido. */
function withEditableFieldsOf(
  current: SpotComposeDescriptor,
  next: SpotComposeDescriptor,
): SpotComposeDescriptor {
  const copy = structuredClone(next);
  const byId = new Map(cardsOf(current).map((card) => [card.id, card]));
  for (const card of cardsOf(copy)) {
    const before = byId.get(card.id);
    if (before)
      Object.assign(card, ...EDITABLE_FIELDS.map((field) => ({ [field]: before[field] })));
  }
  return copy;
}

/**
 * O que a recaptura do preço mudou (D-19, 422): só o nome, o preço por, o preço "de" ou a unidade de **um** card.
 * Qualquer outra diferença (outro bloco, posição, foto, selo, ordem da fala, formato, card novo ou que saiu) ou dois cards
 * mudados é `SPOT_COMPOSED_CHANGE_INVALID`; descritor igual ao atual é `SPOT_OFFER_UNCHANGED`. Compara pelo hash canônico
 * do descritor (a ordem das chaves não conta) e não altera nenhum dos dois descritores.
 */
export function composedCardChange(
  current: SpotComposeDescriptor,
  next: SpotComposeDescriptor,
): SpotComposedCardChange {
  const restIsSame =
    composeDescriptorHash(withEditableFieldsOf(current, next)) === composeDescriptorHash(current);
  if (!restIsSame) throw composedChangeInvalid();
  const before = new Map(cardsOf(current).map((card) => [card.id, card]));
  const changed = cardsOf(next).filter((card) => editableChanged(before.get(card.id), card));
  if (changed.length === 0) throw composedOfferUnchanged();
  if (changed.length > 1) throw composedChangeInvalid();
  const [card] = changed;
  return { cardId: card.id, spoken: card.spokenOrder !== null };
}
