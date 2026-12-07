import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { buildComposedSpotDocument } from './spot-composed-document';
import { composedInputOf } from './spot-composed-document.testutil';
import { SpotPlanError } from './spot-planner';
import { assertDocumentPreparable } from './spot-prepare-rules';
import { roundCost } from './spot-quote';
import { buildHighlights } from './spot-timeline';

/** A peça sem oferta nenhuma, só com a fala de abertura e de fechamento. */
function speechOnly() {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'offers').cards = [];
  descriptor.speech.opening.text = 'Passe na loja hoje.';
  descriptor.speech.closing.text = 'Esperamos você.';
  return buildComposedSpotDocument(composedInputOf(descriptor)).document;
}

describe('spot composto sem ofertas', () => {
  it('o documento leva só a abertura e o fechamento e passa no prepare', () => {
    const document = speechOnly();
    expect(document.beats.map((beat) => beat.kind)).toEqual(['opening', 'closing']);
    expect(() => assertDocumentPreparable(document, 6)).not.toThrow();
    expect(() => buildHighlights(document, [])).not.toThrow();
  });

  it('8 s de fala são cotados: não há a duração mínima do produto', () => {
    expect(roundCost({ document: speechOnly(), audioMs: 8000 }).clipsUsd).toBeGreaterThan(0);
  });

  it('o spot que não é composto continua com o mínimo de 15 s', () => {
    const document = speechOnly();
    const other = { ...document, art: { ...document.art, kind: 'upload' as const } };
    expect(() => roundCost({ document: other, audioMs: 8000 })).toThrow(SpotPlanError);
  });
});
