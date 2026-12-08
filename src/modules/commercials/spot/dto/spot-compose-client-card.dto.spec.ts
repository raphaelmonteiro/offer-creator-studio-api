import { clientCardCopy } from '../domain/spot-compose-client-card.testutil';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeClientCard } from '../domain/spot-compose-descriptor';
import { SpotComposeDescriptorDto } from './spot-compose-descriptor.dto';
import { ValidateSpotComposeDto } from './spot-compose-draft.dto';
import { clone, pipeErrors, throughPipe } from './spot-compose-dto.testutil';

/** O corpo do `POST validate` com `style.clientCard` no lugar do que `clientCard` trouxer (`undefined` tira a chave). */
function bodyWith(clientCard: unknown) {
  const document = clone(composeDescriptorFixture());
  const style = composeBlock(document, 'offers').style as Record<string, unknown>;
  if (clientCard === undefined) delete style.clientCard;
  else style.clientCard = clientCard;
  return { document };
}

const messagesOf = (clientCard: unknown) =>
  pipeErrors(ValidateSpotComposeDto, bodyWith(clientCard));
/** Toda mensagem do 400 cita o trecho recusado: a cópia, e nada mais do descritor, é o que o pipe recusa. */
const refusedAt = (messages: string[], path: string) =>
  messages.length > 0 && messages.every((message) => message.includes(path));
const copyWith = (over: Record<string, unknown>) => ({ ...clientCardCopy(), ...over });

describe('SpotComposeClientCardDto: style.clientCard no descritor (400)', () => {
  it('a cópia do "Card Promo Amarelo" passa e chega ao descritor campo a campo, com o snapshot intacto', async () => {
    const snapshot = {
      theme: { chaveNova: { fundo: [1, 2] }, colors: {} },
      fonts: { 'Anton:400': 1 },
    };
    const result = await throughPipe<ValidateSpotComposeDto>(
      ValidateSpotComposeDto,
      bodyWith(clientCardCopy({ snapshot })),
    );

    expect(result.ok).toBe(true);
    const document = 'value' in result ? result.value.document : null;
    expect(document).toBeInstanceOf(SpotComposeDescriptorDto);
    const offers = document.blocks.find((b) => b.type === 'offers');
    expect(
      (offers as unknown as { style: { clientCard: SpotComposeClientCard } }).style.clientCard,
    ).toEqual(clientCardCopy({ snapshot }));
  });

  it('ausente passa: o estilo de antes da change segue válido', async () => {
    expect(await messagesOf(undefined)).toEqual([]);
  });

  it('null é recusado, na primeira gravação e no reenvio do mesmo corpo', async () => {
    const first = await messagesOf(null);
    const again = await messagesOf(null);

    expect(refusedAt(first, 'clientCard')).toBe(true);
    expect(again).toEqual(first);
  });

  it.each([
    ['lookHash curto', { lookHash: 'xyz' }, 'lookHash'],
    ['lookHash em maiúsculas', { lookHash: '3F9A1C0B7D2E4A65' }, 'lookHash'],
    ['lookHash de 17 hexadecimais', { lookHash: '3f9a1c0b7d2e4a651' }, 'lookHash'],
    ['id vazio', { id: '' }, 'id'],
    ['id que não é texto', { id: 7 }, 'id'],
    ['name vazio', { name: '' }, 'name'],
    ['name de 121 caracteres', { name: 'n'.repeat(121) }, 'name'],
    ['capturedAt "ontem"', { capturedAt: 'ontem' }, 'capturedAt'],
    ['capturedAt com fuso fora do UTC', { capturedAt: '2026-12-08T11:30:00-03:00' }, 'capturedAt'],
    ['capturedAt só com a data', { capturedAt: '2026-12-08' }, 'capturedAt'],
    ['capturedAt com dia que não existe', { capturedAt: '2026-02-30T10:00:00.000Z' }, 'capturedAt'],
    ['snapshot lista', { snapshot: [] }, 'snapshot'],
    ['snapshot nulo', { snapshot: null }, 'snapshot'],
    ['snapshot texto', { snapshot: 'x' }, 'snapshot'],
  ])('campo da cópia inválido, %s: 400 no campo', async (_title, over, field) => {
    expect(refusedAt(await messagesOf(copyWith(over)), `clientCard.${field}`)).toBe(true);
  });

  it('o nome de 120 caracteres e a hora sem milissegundos passam', async () => {
    expect(await messagesOf(copyWith({ name: 'n'.repeat(120) }))).toEqual([]);
    expect(await messagesOf(copyWith({ capturedAt: '2026-12-08T14:30:00Z' }))).toEqual([]);
  });

  it('chave desconhecida na cópia é 400, como nos outros objetos do descritor', async () => {
    expect(await messagesOf(copyWith({ preset: 'x' }))).toEqual([
      expect.stringContaining('preset should not exist'),
    ]);
  });
});
