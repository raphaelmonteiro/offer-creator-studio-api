import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { SpotComposeDescriptorDto } from './spot-compose-descriptor.dto';
import { ValidateSpotComposeDto } from './spot-compose-draft.dto';
import { clone, pipeErrors, throughPipe } from './spot-compose-dto.testutil';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** O corpo do `POST validate` com o descritor de teste mudado por `mutate`; devolve a primeira mensagem do 400 (vazio se passa). */
async function errorsOf(mutate: (document: Json) => void): Promise<string[]> {
  const document = clone(composeDescriptorFixture()) as Json;
  mutate(document);
  return (await pipeErrors(ValidateSpotComposeDto, { document })).slice(0, 1);
}

const block = (document: Json, type: string): Json =>
  document.blocks.find((b: Json) => b.type === type);

describe('SpotComposeDescriptorDto: forma do descritor (400)', () => {
  it('a Grade com personagem no rodapé passa, e o reenvio do mesmo corpo dá o mesmo resultado', async () => {
    const body = { document: clone(composeDescriptorFixture()) };
    const first = await throughPipe<ValidateSpotComposeDto>(ValidateSpotComposeDto, body);
    const second = await throughPipe<ValidateSpotComposeDto>(ValidateSpotComposeDto, body);
    expect(first.ok && second.ok).toBe(true);
    expect(JSON.parse(JSON.stringify(first))).toEqual(JSON.parse(JSON.stringify(second)));
    expect('value' in first && first.value.document).toBeInstanceOf(SpotComposeDescriptorDto);
  });

  it('versão de descritor desconhecida, formato fora da lista e tipo de bloco desconhecido', async () => {
    expect(await errorsOf((d) => (d.schemaVersion = 2))).toEqual([
      expect.stringContaining('schemaVersion'),
    ]);
    expect(await errorsOf((d) => (d.format = '1:1'))).toEqual([expect.stringContaining('format')]);
    const all = await pipeErrors(ValidateSpotComposeDto, {
      document: {
        ...clone(composeDescriptorFixture()),
        blocks: [{ ...clone(composeDescriptorFixture().blocks[0]), type: 'sticker' }],
      },
    });
    expect(all).toEqual(expect.arrayContaining([expect.stringContaining('blocks.0.type')]));
  });

  it('retângulo mal formado: w igual a 0, h faltando, texto no lugar do número', async () => {
    expect(await errorsOf((d) => (d.blocks[2].rect.w = 0))).toEqual([
      expect.stringContaining('blocks.2.rect.w'),
    ]);
    expect(await errorsOf((d) => delete d.blocks[2].rect.h)).toEqual([
      expect.stringContaining('blocks.2.rect.h'),
    ]);
    expect(await errorsOf((d) => (d.blocks[2].rect.x = '0.1'))).toEqual([
      expect.stringContaining('blocks.2.rect.x'),
    ]);
    expect(await errorsOf((d) => (d.blocks[2].rect.y = NaN))).toEqual([
      expect.stringContaining('blocks.2.rect.y'),
    ]);
  });

  it('clientId e arrangement nulos ou ausentes passam; blocks, speech e format nulos não', async () => {
    expect(await errorsOf((d) => ((d.clientId = null), (d.arrangement = null)))).toEqual([]);
    expect(await errorsOf((d) => (delete d.clientId, delete d.arrangement))).toEqual([]);
    expect(await errorsOf((d) => (d.blocks = null))).toEqual([expect.stringContaining('blocks')]);
    expect(await errorsOf((d) => (d.speech = null))).toEqual([expect.stringContaining('speech')]);
    expect(await errorsOf((d) => (d.format = null))).toEqual([expect.stringContaining('format')]);
    expect(await errorsOf((d) => (d.clientId = 'não é uuid'))).toEqual([
      expect.stringContaining('clientId'),
    ]);
  });

  it('mais de cinco blocos, id que não é uuid, z fracionário e campo desconhecido', async () => {
    expect(await errorsOf((d) => d.blocks.push(clone(d.blocks[0])))).toEqual([
      expect.stringContaining('blocks'),
    ]);
    expect(await errorsOf((d) => (d.blocks[0].id = 'x'))).toEqual([
      expect.stringContaining('blocks.0.id'),
    ]);
    expect(await errorsOf((d) => (d.blocks[0].z = 0.5))).toEqual([
      expect.stringContaining('blocks.0.z'),
    ]);
    expect(await errorsOf((d) => (d.blocks[0].extra = 1))).toEqual([
      expect.stringContaining('extra'),
    ]);
  });

  it('fala: texto até 450 caracteres (vazio vale), origem da lista', async () => {
    expect(await errorsOf((d) => (d.speech.opening.text = ''))).toEqual([]);
    expect(await errorsOf((d) => (d.speech.opening.text = 'a'.repeat(450)))).toEqual([]);
    expect(await errorsOf((d) => (d.speech.opening.text = 'a'.repeat(451)))).toEqual([
      expect.stringContaining('speech.opening.text'),
    ]);
    expect(await errorsOf((d) => (d.speech.closing.text = 'a'.repeat(451)))).toEqual([
      expect.stringContaining('speech.closing.text'),
    ]);
    expect(await errorsOf((d) => (d.speech.closing.source = 'robot'))).toEqual([
      expect.stringContaining('speech.closing.source'),
    ]);
  });

  it('o fundo: degradê pronto, cor fora do hex, ângulo fora da faixa, fundo gerado sem imagem', async () => {
    const gradient = { kind: 'gradient', from: '#1E40AF', to: '#3B82F6', angleDeg: 180 };
    expect(await errorsOf((d) => (block(d, 'background').fill = gradient))).toEqual([]);
    expect(await errorsOf((d) => (block(d, 'background').fill.color = 'verde'))).toEqual([
      expect.stringContaining('fill.color'),
    ]);
    expect(await errorsOf((d) => (block(d, 'background').fill.color = '#0E7A3'))).toEqual([
      expect.stringContaining('fill.color'),
    ]);
    expect(
      await errorsOf((d) => (block(d, 'background').fill = { ...gradient, angleDeg: 361 })),
    ).toEqual([expect.stringContaining('fill.angleDeg')]);
    expect(await errorsOf((d) => (block(d, 'background').fill = { kind: 'ai' }))).toEqual([
      expect.stringContaining('fill.imageId'),
    ]);
    expect(await errorsOf((d) => (block(d, 'background').fill = null))).toEqual(
      expect.arrayContaining([expect.stringContaining('fill')]),
    );
  });

  it('descrição do fundo até 300 caracteres e até 50 ids gerados, sem repetição', async () => {
    expect(await errorsOf((d) => (block(d, 'background').ai.prompt = 'a'.repeat(300)))).toEqual([]);
    expect(await errorsOf((d) => (block(d, 'background').ai.prompt = 'a'.repeat(301)))).toEqual([
      expect.stringContaining('ai.prompt'),
    ]);
    const ids = Array.from(
      { length: 51 },
      (_, i) => `00000000-0000-4000-8000-${String(900 + i).padStart(12, '0')}`,
    );
    expect(
      await errorsOf((d) => (block(d, 'background').ai.generatedIds = ids.slice(0, 50))),
    ).toEqual([]);
    expect(await errorsOf((d) => (block(d, 'background').ai.generatedIds = ids))).toEqual([
      expect.stringContaining('generatedIds'),
    ]);
    expect(
      await errorsOf((d) => (block(d, 'background').ai.generatedIds = [ids[0], ids[0]])),
    ).toEqual([expect.stringContaining('generatedIds')]);
    expect(await errorsOf((d) => (block(d, 'background').ai.generatedIds = ['x']))).toEqual([
      expect.stringContaining('generatedIds'),
    ]);
  });

  it('a faixa: sem cor é 400, sem faixa dispensa os cantos, degradê precisa dos três campos', async () => {
    expect(
      await errorsOf((d) => (block(d, 'footer').band = { kind: 'solid', corners: 'square' })),
    ).toEqual([expect.stringContaining('band.color')]);
    expect(
      await errorsOf((d) => (block(d, 'footer').band = { kind: 'solid', color: '#FFD60A' })),
    ).toEqual([expect.stringContaining('band.corners')]);
    expect(await errorsOf((d) => (block(d, 'header').band = { kind: 'none' }))).toEqual([]);
    expect(
      await errorsOf(
        (d) =>
          (block(d, 'header').band = {
            kind: 'gradient',
            corners: 'rounded',
            from: '#000000',
            to: '#FFFFFF',
          }),
      ),
    ).toEqual([expect.stringContaining('band.angleDeg')]);
    expect(await errorsOf((d) => (block(d, 'header').band = { kind: 'ribbon' }))).toEqual([
      expect.stringContaining('band.kind'),
    ]);
  });

  it('elementos: até 10 por bloco, tamanho e cor da lista, texto longo demais para qualquer tipo', async () => {
    const element = (d: Json, kind: string): Json =>
      block(d, 'footer').elements.find((e: Json) => e.kind === kind);
    expect(
      await errorsOf((d) =>
        block(d, 'header').elements.push(...Array(9).fill(clone(block(d, 'header').elements[0]))),
      ),
    ).toEqual([expect.stringContaining('elements')]);
    expect(await errorsOf((d) => (element(d, 'validity').size = 'XL'))).toEqual([
      expect.stringContaining('size'),
    ]);
    expect(await errorsOf((d) => (element(d, 'validity').color = 'preto'))).toEqual([
      expect.stringContaining('color'),
    ]);
    expect(await errorsOf((d) => (element(d, 'validity').text = 'a'.repeat(81)))).toEqual([
      expect.stringContaining('text'),
    ]);
    expect(await errorsOf((d) => (element(d, 'validity').text = null))).toEqual([
      expect.stringContaining('text'),
    ]);
    // caractere de controle no texto é da estrutura (400 SPOT_COMPOSE_DOCUMENT_INVALID, spot-compose-structure.spec.ts)
    expect(await errorsOf((d) => (element(d, 'validity').text = 'bom\x01dia'))).toEqual([]);
  });

  it('align passa pela forma de propósito (null, valor e logo): quem recusa é a estrutura, com o código do modo', async () => {
    const slogan = (d: Json): Json => block(d, 'header').elements[1];
    expect(await errorsOf((d) => (slogan(d).align = null))).toEqual([]);
    expect(await errorsOf((d) => (slogan(d).align = 'justify'))).toEqual([]);
    expect(await errorsOf((d) => (block(d, 'header').elements[0].align = 'left'))).toEqual([]);
  });
});

describe('SpotComposeDescriptorDto: cards, estilo e personagem (400)', () => {
  const card = (d: Json, position = 0): Json => block(d, 'offers').cards[position];

  it('o selo, o nome e a unidade têm limite; o selo de 16 caracteres passa', async () => {
    expect(await errorsOf((d) => (card(d).badge = 'a'.repeat(16)))).toEqual([]);
    expect(await errorsOf((d) => (card(d).badge = 'a'.repeat(17)))).toEqual([
      expect.stringContaining('badge'),
    ]);
    expect(await errorsOf((d) => (card(d).name = 'a'.repeat(61)))).toEqual([
      expect.stringContaining('name'),
    ]);
    expect(await errorsOf((d) => (card(d).unit = 'a'.repeat(21)))).toEqual([
      expect.stringContaining('unit'),
    ]);
    expect(await errorsOf((d) => (card(d).name = 'Arroz\x07'))).toEqual([
      expect.stringContaining('name'),
    ]);
  });

  it('preço ilegível e nome em branco passam pela forma: quem recusa é a regra (422), com o card em details', async () => {
    expect(await errorsOf((d) => ((card(d).price = '0'), (card(d, 1).price = 'abc')))).toEqual([]);
    expect(await errorsOf((d) => (card(d).name = '  '))).toEqual([]);
    expect(await errorsOf((d) => (card(d).price = 24.9))).toEqual([
      expect.stringContaining('price'),
    ]);
    expect(await errorsOf((d) => (card(d).price = null))).toEqual([
      expect.stringContaining('price'),
    ]);
    expect(await errorsOf((d) => (card(d).price = '1'.repeat(21)))).toEqual([
      expect.stringContaining('price'),
    ]);
  });

  it('originalPrice, unit, badge e spokenOrder nulos ou ausentes passam; spokenOrder zero ou fracionário não', async () => {
    const empty = (d: Json): void => {
      Object.assign(card(d), { originalPrice: null, unit: null, badge: null, spokenOrder: null });
    };
    expect(await errorsOf(empty)).toEqual([]);
    expect(
      await errorsOf((d) =>
        ['originalPrice', 'unit', 'badge', 'spokenOrder'].forEach((key) => delete card(d)[key]),
      ),
    ).toEqual([]);
    expect(await errorsOf((d) => (card(d).spokenOrder = 0))).toEqual([
      expect.stringContaining('spokenOrder'),
    ]);
    expect(await errorsOf((d) => (card(d).spokenOrder = 1.5))).toEqual([
      expect.stringContaining('spokenOrder'),
    ]);
  });

  it('até 50 cards na forma (o 13º é pendência, não 400); galleryImageId precisa ser uuid', async () => {
    const many =
      (count: number) =>
      (d: Json): void => {
        block(d, 'offers').cards = Array.from({ length: count }, (_, i) => ({
          ...clone(card(d)),
          id: `00000000-0000-4000-8000-${String(700 + i).padStart(12, '0')}`,
        }));
      };
    expect(await errorsOf(many(13))).toEqual([]);
    expect(await errorsOf(many(50))).toEqual([]);
    expect(await errorsOf(many(51))).toEqual([expect.stringContaining('cards')]);
    expect(await errorsOf((d) => (card(d).galleryImageId = 'x'))).toEqual([
      expect.stringContaining('galleryImageId'),
    ]);
  });

  it('modelo do selo e cores do estilo e do painel', async () => {
    expect(await errorsOf((d) => (block(d, 'offers').style.model = 'green_seal'))).toEqual([
      expect.stringContaining('style.model'),
    ]);
    expect(await errorsOf((d) => (block(d, 'offers').style.priceColor = 'amarelo'))).toEqual([
      expect.stringContaining('priceColor'),
    ]);
    expect(await errorsOf((d) => (block(d, 'offers').panel.corners = 'round'))).toEqual([
      expect.stringContaining('panel.corners'),
    ]);
    expect(await errorsOf((d) => (block(d, 'offers').style.showUnit = 'sim'))).toEqual([
      expect.stringContaining('showUnit'),
    ]);
  });

  it('personagem: enquadramento da lista, versão da ficha, corte com null e a linha do corte', async () => {
    const character = (d: Json): Json => block(d, 'character');
    expect(await errorsOf((d) => (character(d).framing = 'close'))).toEqual([
      expect.stringContaining('framing'),
    ]);
    expect(await errorsOf((d) => (character(d).bibleVersion = 0))).toEqual([
      expect.stringContaining('bibleVersion'),
    ]);
    expect(await errorsOf((d) => (character(d).cut.ratio = 1.2))).toEqual([
      expect.stringContaining('cut.ratio'),
    ]);
    expect(await errorsOf((d) => (character(d).cut = { ratio: null, touches: null }))).toEqual([]);
    expect(await errorsOf((d) => (character(d).cut = {}))).toEqual([]);
    expect(await errorsOf((d) => (character(d).cut = null))).toEqual(
      expect.arrayContaining([expect.stringContaining('cut')]),
    );
    expect(
      await errorsOf((d) => (character(d).cut.touches = { kind: 'piece_edge', edge: 'top' })),
    ).toEqual([]);
    expect(
      await errorsOf((d) => (character(d).cut.touches = { kind: 'block_edge', edge: 'top' })),
    ).toEqual([expect.stringContaining('blockId')]);
    expect(
      await errorsOf((d) => (character(d).cut.touches = { kind: 'piece_edge', edge: 'middle' })),
    ).toEqual([expect.stringContaining('edge')]);
    expect(
      await errorsOf((d) => (character(d).cut.touches = { kind: 'wall', edge: 'top' })),
    ).toEqual([expect.stringContaining('kind')]);
  });

  it('o bloco de ofertas aceita o descritor sem cards ([])', async () => {
    expect(await errorsOf((d) => (composeBlock(d as never, 'offers').cards = []))).toEqual([]);
  });
});
