import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { CreateSpotComposeDraftDto, SaveSpotComposeDraftDto } from './spot-compose-draft.dto';
import { clone, pipeErrors } from './spot-compose-dto.testutil';

const KEY = '11111111-1111-4111-8111-111111111111';

/** Cada interruptor e o bloco que o guarda: o descritor é o rascunho inteiro, então nenhum tem padrão silencioso (PV-1). */
const SWITCHES: ReadonlyArray<readonly [string, string]> = [
  ['sloganInOpening', 'header'],
  ['addressValidityInClosing', 'footer'],
  ['panel', 'offers'],
  ['style', 'offers'],
  ['ai', 'background'],
  ['cut', 'character'],
];

type Missing = 'null' | 'absent';

/** O descritor de teste com o interruptor `key` do bloco `type` nulo ou apagado. */
function documentWithout(type: string, key: string, how: Missing): object {
  const document = clone(composeDescriptorFixture());
  const block = document.blocks.find((b) => b.type === type) as unknown as Record<string, unknown>;
  if (how === 'null') block[key] = null;
  else delete block[key];
  return document;
}

const saveBody = (document: object): object => ({
  mutationId: KEY,
  expectedRevision: 1,
  title: 'Ofertas da semana 49',
  tier: 'economico',
  preset: 'apresenta',
  document,
});

describe('SpotComposeDescriptorDto: interruptor nulo ou ausente é 400 (PV-1, L-24)', () => {
  it('o corpo de teste sem nada mudado passa', async () => {
    expect(
      await pipeErrors(SaveSpotComposeDraftDto, saveBody(clone(composeDescriptorFixture()))),
    ).toEqual([]);
  });

  describe.each(SWITCHES)('%s (bloco %s)', (key, type) => {
    it.each<Missing>(['null', 'absent'])(
      '%s: o PUT dá 400 com o campo na mensagem, na primeira gravação e no reenvio do mesmo corpo',
      async (how) => {
        const body = saveBody(documentWithout(type, key, how));
        const first = await pipeErrors(SaveSpotComposeDraftDto, body);
        const resend = await pipeErrors(SaveSpotComposeDraftDto, body);
        expect(first.length).toBeGreaterThan(0);
        expect(first.some((message) => message.includes(key))).toBe(true);
        expect(resend).toEqual(first);
      },
    );

    it.each<Missing>(['null', 'absent'])('%s: o POST de criar também dá 400', async (how) => {
      const body = { creationKey: KEY, document: documentWithout(type, key, how) };
      const messages = await pipeErrors(CreateSpotComposeDraftDto, body);
      expect(messages.some((message) => message.includes(key))).toBe(true);
    });
  });
});
