import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { saveBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { httpFailure, USER } from './spot-compose-draft.testutil';

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const header = (d: SpotComposeDescriptor) => composeBlock(d, 'header');
const footer = (d: SpotComposeDescriptor) => composeBlock(d, 'footer');

/** O corpo da spec "Normalização na gravação": espaços nas pontas, campos em branco e cores em minúsculas. */
function untidy(d: SpotComposeDescriptor): void {
  Object.assign(offers(d).cards[4], {
    name: '  Arroz Tipo 1 5kg ',
    unit: ' pct ',
    badge: ' Oferta ',
  });
  Object.assign(offers(d).cards[5], { unit: '', badge: '   ', originalPrice: '' });
  Object.assign(header(d).elements[1], { text: ' Ofertas que cabem no bolso ' });
  Object.assign(footer(d).elements[2], { text: 'Ofertas válidas de 02/12 a 06/12 ' });
  Object.assign(d.speech.opening, { text: '  Olá! Aqui é o Fazendeiro, do Mercado Bom Preço. ' });
  Object.assign(d.speech.closing, { text: 'Corre pro Bom Preço! ' });
  composeBlock(d, 'background').ai.prompt = ' Raios de sol verdes ';
  composeBlock(d, 'background').fill = { kind: 'solid', color: '#0e7a3b' };
  footer(d).band = { kind: 'solid', color: '#ffd60a', corners: 'square' };
}

describe('SpotComposeDraftSaveService.save: normalização na gravação (D-37)', () => {
  it('grava os valores normalizados, a leitura devolve os mesmos e salvar de novo o lido não muda nada', async () => {
    const { saver, service, row, id, config } = await worldWithDraft();

    const saved = await saver.save(
      USER,
      id,
      saveBody({ title: '  Ofertas da semana 49 ' }, untidy),
      config,
    );
    const read = await service.get(USER, id, config);

    for (const document of [saved.draft.document, read.draft.document, row.document]) {
      expect(header(document).elements[1]).toMatchObject({ text: 'Ofertas que cabem no bolso' });
      expect(footer(document).elements[2]).toMatchObject({
        text: 'Ofertas válidas de 02/12 a 06/12',
      });
      expect(footer(document).band).toMatchObject({ color: '#FFD60A' });
      expect(composeBlock(document, 'background')).toMatchObject({
        fill: { kind: 'solid', color: '#0E7A3B' },
        ai: { prompt: 'Raios de sol verdes', generatedIds: [] },
      });
      expect([document.speech.opening.text, document.speech.closing.text]).toEqual([
        'Olá! Aqui é o Fazendeiro, do Mercado Bom Preço.',
        'Corre pro Bom Preço!',
      ]);
      expect(offers(document).cards[4]).toMatchObject({
        name: 'Arroz Tipo 1 5kg',
        unit: 'pct',
        badge: 'Oferta',
      });
      expect(offers(document).cards[5]).toMatchObject({
        unit: null,
        badge: null,
        originalPrice: null,
      });
    }
    expect(row.title).toBe('Ofertas da semana 49');

    const again = await saver.save(
      USER,
      id,
      saveBody({ expectedRevision: 2, document: asDescriptorDto(read.draft.document) }),
      config,
    );

    expect(again.draft.document).toStrictEqual(read.draft.document);
    expect(row.document).toStrictEqual(read.draft.document);
  });

  it('o limite conta os espaços: slogan com 59 letras e 2 espaços no fim é 400 no texto do slogan, sem gravar', async () => {
    const { saver, row, id, config } = await worldWithDraft();
    const before = JSON.stringify(row);

    const failure = await httpFailure(
      saver.save(
        USER,
        id,
        saveBody({}, (d) => Object.assign(header(d).elements[1], { text: `${'a'.repeat(59)}  ` })),
        config,
      ),
    );

    expect(failure).toMatchObject({
      status: 400,
      body: {
        code: 'SPOT_COMPOSE_DOCUMENT_INVALID',
        details: { path: 'blocks[1].elements[1].text' },
      },
    });
    expect(JSON.stringify(row)).toBe(before);
  });
});
