import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';
import type { SpotComposeCard, SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeIssuesOf } from './spot-compose-issue-rules';
import { composeIssueInput } from './spot-compose-rules.testutil';

const covered = (below: string, above: string) =>
  `O card "${below}" está embaixo do card "${above}". Afaste os cards para criar o vídeo.`;

/** O descritor de teste com só os cards pedidos (fala, nome e preço como vierem) e o retângulo de cada um. */
function withCards(
  rects: Array<[SpotComposeCard['rect'], Partial<SpotComposeCard>?]>,
): SpotComposeDescriptor {
  const document = composeDescriptorFixture();
  const block = composeBlock(document, 'offers');
  const [template] = block.cards;
  block.cards = rects.map(([rect, fields], index) => ({
    ...template,
    id: COMPOSE_IDS.card(index + 1),
    name: `Card ${index + 1}`,
    spokenOrder: index + 1,
    ...fields,
    rect,
  }));
  return document;
}

const coveredIssues = (document: SpotComposeDescriptor) =>
  composeIssuesOf(composeIssueInput({ document })).issues.filter(
    (issue) => issue.code === 'SPOT_COMPOSE_CARD_COVERED',
  );

const FRANGO = { x: 0.52, y: 0.3, w: 0.42, h: 0.18 };

describe('SPOT_COMPOSE_CARD_COVERED (card coberto por outro card)', () => {
  it('Cupim sobre Frango: 0,05 × 0,04 de sobreposição dá a pendência no card de baixo, que bloqueia', () => {
    const document = withCards([
      [FRANGO, { name: 'Frango Assado' }],
      [{ x: 0.15, y: 0.44, w: 0.42, h: 0.18 }, { name: 'Cupim Bovino' }],
    ]);

    expect(coveredIssues(document)).toEqual([
      {
        code: 'SPOT_COMPOSE_CARD_COVERED',
        part: 3,
        blockId: COMPOSE_IDS.offers,
        elementId: COMPOSE_IDS.card(1),
        field: null,
        message: covered('Frango Assado', 'Cupim Bovino'),
        blocksCreate: true,
      },
    ]);
  });

  it('o card desenhado depois fica por cima: com a ordem da lista trocada, a pendência passa para o outro', () => {
    const document = withCards([
      [{ x: 0.15, y: 0.44, w: 0.42, h: 0.18 }, { name: 'Cupim Bovino' }],
      [FRANGO, { name: 'Frango Assado' }],
    ]);

    expect(coveredIssues(document)).toEqual([
      expect.objectContaining({
        elementId: COMPOSE_IDS.card(1),
        message: covered('Cupim Bovino', 'Frango Assado'),
      }),
    ]);
  });

  it('cards encostados (borda ou canto em comum) não dão pendência', () => {
    const edge = withCards([[FRANGO], [{ ...FRANGO, x: 0.94 }]]);
    const below = withCards([[FRANGO], [{ ...FRANGO, y: 0.48 }]]);
    const corner = withCards([[FRANGO], [{ ...FRANGO, x: 0.94, y: 0.48 }]]);

    expect([edge, below, corner].map((document) => coveredIssues(document))).toEqual([[], [], []]);
  });

  it('a tolerância é de 0,001 de área: 0,0009 passa e 0,00117 cobre', () => {
    const thin = (overlapW: number) =>
      withCards([[{ x: 0, y: 0, w: 0.5, h: 0.2 }], [{ x: 0.5 - overlapW, y: 0, w: 0.5, h: 0.2 }]]);

    expect(coveredIssues(thin(0.0045))).toEqual([]);
    expect(coveredIssues(thin(0.00585))).toHaveLength(1);
  });

  it('bloco escondido: sem SPOT_COMPOSE_CARD_COVERED, vale a pendência de ofertas escondidas', () => {
    const document = withCards([[FRANGO], [{ ...FRANGO, x: 0.5 }]]);
    composeBlock(document, 'offers').visible = false;

    expect(coveredIssues(document)).toEqual([]);
    expect(
      composeIssuesOf(composeIssueInput({ document })).issues.map((issue) => issue.code),
    ).toContain('SPOT_COMPOSE_OFFERS_HIDDEN');
  });

  it('coberto por dois cards, a mensagem cita o primeiro desenhado depois dele', () => {
    const document = withCards([
      [{ x: 0, y: 0, w: 0.4, h: 0.4 }],
      [{ x: 0.1, y: 0.1, w: 0.4, h: 0.4 }],
      [{ x: 0.2, y: 0.05, w: 0.4, h: 0.4 }],
    ]);

    const issues = coveredIssues(document);

    expect(issues.map((issue) => [issue.elementId, issue.message])).toEqual([
      [COMPOSE_IDS.card(1), covered('Card 1', 'Card 2')],
      [COMPOSE_IDS.card(2), covered('Card 2', 'Card 3')],
    ]);
  });

  it('o card "só na tela" também é coberto, e o que cobre pode ser um card só na tela', () => {
    const document = withCards([
      [FRANGO, { spokenOrder: null }],
      [{ ...FRANGO, x: 0.5 }, { spokenOrder: null }],
    ]);

    expect(coveredIssues(document)).toEqual([
      expect.objectContaining({ elementId: COMPOSE_IDS.card(1) }),
    ]);
  });

  it('afastar resolve: o mesmo descritor sem a sobreposição não tem a pendência', () => {
    const overlapping = withCards([[FRANGO], [{ ...FRANGO, x: 0.5 }]]);
    const apart = withCards([[FRANGO], [{ ...FRANGO, x: 0.04, y: 0.6 }]]);

    expect(coveredIssues(overlapping)).toHaveLength(1);
    expect(coveredIssues(apart)).toEqual([]);
  });

  it('o descritor de teste (seis cards sem sobreposição) não tem a pendência', () => {
    expect(coveredIssues(composeDescriptorFixture())).toEqual([]);
  });
});
