import { composeBlock } from './spot-compose-descriptor.testutil';
import { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeIssuesOf } from './spot-compose-issue-rules';
import { composeConfigFixture, composeIssueInput } from './spot-compose-rules.testutil';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { COMPOSE_IDS } from './spot-compose-descriptor.testutil';

const TOO_SHORT =
  'A fala ficou com menos de 15 s. Acrescente uma oferta ou alongue o texto da abertura ou do fechamento.';
const TOO_LONG =
  'A fala ficou com mais de 30 s. Tire uma oferta ou encurte o texto da abertura ou do fechamento.';

/** O exemplo sem "Arroz Tipo 1 5kg": 27,0 s (31,3 s menos os 4,3 s da oferta). */
function exampleWithoutArroz(): SpotComposeDescriptor {
  const descriptor = speechExampleDescriptor();
  composeBlock(descriptor, 'offers').cards[4].spokenOrder = null;
  return descriptor;
}

const issuesOf = (document: SpotComposeDescriptor, durationS?: { min: number; max: number }) =>
  composeIssuesOf(
    composeIssueInput({
      document,
      ...(durationS ? { config: composeConfigFixture({ durationS }) } : {}),
    }),
  );

describe('SPOT_DURATION_OUT_OF_RANGE (fala fora de 15 a 30 s)', () => {
  it('longa: 31,3 s dá a pendência da parte 3 que bloqueia, no bloco de ofertas e com field "speech"', () => {
    expect(issuesOf(speechExampleDescriptor())).toEqual({
      issues: [
        {
          code: 'SPOT_DURATION_OUT_OF_RANGE',
          part: 3,
          blockId: COMPOSE_IDS.offers,
          elementId: null,
          field: 'speech',
          message: TOO_LONG,
          blocksCreate: true,
        },
      ],
      canCreate: false,
    });
  });

  it('curta: só uma oferta falada e sem abertura nem fechamento (4,3 s)', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    descriptor.speech.closing.text = '';
    composeBlock(descriptor, 'offers').cards.forEach((card, index) => {
      if (index > 0) card.spokenOrder = null;
    });
    const { issues, canCreate } = issuesOf(descriptor);
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_DURATION_OUT_OF_RANGE',
        field: 'speech',
        message: TOO_SHORT,
      }),
    ]);
    expect(canCreate).toBe(false);
  });

  it('dentro de 15 a 30 s (27,0 s): sem a pendência', () => {
    expect(issuesOf(exampleWithoutArroz())).toEqual({ issues: [], canCreate: true });
  });

  it('sem oferta falada: só SPOT_COMPOSE_SPOKEN_OFFER_MISSING, mesmo com a fala curta', () => {
    const descriptor = speechExampleDescriptor();
    composeBlock(descriptor, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    expect(issuesOf(descriptor).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_SPOKEN_OFFER_MISSING',
    ]);
  });

  it('bloco de ofertas escondido: só a pendência de ofertas escondidas, sem a duração', () => {
    const descriptor = speechExampleDescriptor();
    composeBlock(descriptor, 'offers').visible = false;
    expect(issuesOf(descriptor).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_OFFERS_HIDDEN',
    ]);
  });

  it('limites da configuração: spot.durationS de 15 a 25 e fala de 27 s dá "mais de 25 s"', () => {
    const { issues } = issuesOf(exampleWithoutArroz(), { min: 15, max: 25 });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_DURATION_OUT_OF_RANGE',
        message:
          'A fala ficou com mais de 25 s. Tire uma oferta ou encurte o texto da abertura ou do fechamento.',
      }),
    ]);
  });

  it('o mínimo da configuração entra na mensagem de "menos de"', () => {
    const { issues } = issuesOf(exampleWithoutArroz(), { min: 28, max: 40 });
    expect(issues.map((issue) => issue.message)).toEqual([
      'A fala ficou com menos de 28 s. Acrescente uma oferta ou alongue o texto da abertura ou do fechamento.',
    ]);
  });

  it('os limites valem: a fala de 27,0 s com mínimo 27 ou máximo 27 não tem pendência, e 0,1 s de diferença tem', () => {
    const document = exampleWithoutArroz();
    expect(issuesOf(document, { min: 27, max: 27 }).issues).toEqual([]);
    expect(issuesOf(document, { min: 27.1, max: 40 }).issues).toHaveLength(1);
    expect(issuesOf(document, { min: 1, max: 26.9 }).issues).toHaveLength(1);
  });
});
