import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { ValidateSpotComposeDto } from './spot-compose-draft.dto';
import { clone, pipeErrors } from './spot-compose-dto.testutil';

/** O bloco de ofertas é o terceiro do descritor de teste; o campo vai no primeiro card. No `POST validate` o caminho começa por `document`. */
export const CARD_PATH = 'document.blocks.2.cards.0';

/** O corpo do `POST validate` com `imageCopies` no primeiro card; `undefined` deixa o campo de fora. */
export function bodyWithImageCopies(imageCopies: unknown): { document: object } {
  const document = clone(composeDescriptorFixture());
  const [card] = composeBlock(document, 'offers').cards;
  Reflect.set(card, 'imageCopies', imageCopies);
  return { document };
}

/** As mensagens do 400 do `POST validate` com `imageCopies` no primeiro card (vazio quando o corpo passa). */
export const imageCopiesErrors = (imageCopies: unknown): Promise<string[]> =>
  pipeErrors(ValidateSpotComposeDto, bodyWithImageCopies(imageCopies));

/** O 400 de verdade: toda mensagem começa pelo caminho do card e alguma cita o campo recusado. */
export function expectRefusedAt(messages: string[], field: string): void {
  expect(messages.length).toBeGreaterThan(0);
  expect(messages.every((message) => message.startsWith(`${CARD_PATH}.`))).toBe(true);
  expect(messages.some((message) => message.includes(field))).toBe(true);
}
