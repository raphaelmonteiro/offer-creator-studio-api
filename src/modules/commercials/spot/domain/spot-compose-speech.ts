import { offerSpokenText } from './spot-beats';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/** Uma fala da peça composta: `text` é o que o personagem diz (`offerSpokenText` na oferta, o texto aparado nas outras). */
export type ComposedSpeechLine =
  | { kind: 'opening'; text: string }
  | { kind: 'offer'; cardId: string; name: string; price: string; text: string }
  | { kind: 'closing'; text: string };

/**
 * A fala da peça composta, na ordem (D-24 da 56, C-8 da 60; pura): a abertura se tiver texto, uma fala por card falado
 * de cada bloco de ofertas visível, na ordem de `spokenOrder`, e o fechamento se tiver texto. O `cardId` é o id da
 * oferta no spot (D-10 da 56). Card "só na tela" (`spokenOrder: null`) e bloco escondido não falam. É a função que a
 * estimativa de duração, as pendências e a criação do spot (62) leem, para não haver duas contas da mesma fala.
 */
export function composedSpeechLines(descriptor: SpotComposeDescriptor): ComposedSpeechLine[] {
  const spoken = composeBlocksOf(descriptor, 'offers')
    .filter((block) => block.visible)
    .flatMap((block) => block.cards)
    .filter((card) => card.spokenOrder !== null)
    .sort((a, b) => a.spokenOrder - b.spokenOrder);
  const offers = spoken.map(
    (card): ComposedSpeechLine => ({
      kind: 'offer',
      cardId: card.id,
      name: card.name,
      price: card.price,
      text: offerSpokenText(card),
    }),
  );
  const opening = descriptor.speech.opening.text.trim();
  const closing = descriptor.speech.closing.text.trim();
  return [
    ...(opening ? [{ kind: 'opening' as const, text: opening }] : []),
    ...offers,
    ...(closing ? [{ kind: 'closing' as const, text: closing }] : []),
  ];
}
