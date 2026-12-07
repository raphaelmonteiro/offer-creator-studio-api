import { composeBlock } from './spot-compose-descriptor.testutil';
import { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeIssuesOf } from './spot-compose-issue-rules';
import { composeConfigFixture, composeIssueInput } from './spot-compose-rules.testutil';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { COMPOSE_IDS } from './spot-compose-descriptor.testutil';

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

describe('SPOT_DURATION_OUT_OF_RANGE (fala acima do máximo)', () => {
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

  it('curta: uma oferta falada sem abertura nem fechamento (4,3 s) não tem pendência', () => {
    const descriptor = speechExampleDescriptor();
    descriptor.speech.opening.text = '';
    descriptor.speech.closing.text = '';
    composeBlock(descriptor, 'offers').cards.forEach((card, index) => {
      if (index > 0) card.spokenOrder = null;
    });
    expect(issuesOf(descriptor)).toEqual({ issues: [], canCreate: true });
  });

  it('dentro do máximo (27,0 s): sem a pendência', () => {
    expect(issuesOf(exampleWithoutArroz())).toEqual({ issues: [], canCreate: true });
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

  it('o máximo vale: 27,0 s com máximo 27 passa e com 26,9 não; o mínimo da configuração é ignorado', () => {
    const document = exampleWithoutArroz();
    expect(issuesOf(document, { min: 28, max: 27 }).issues).toEqual([]);
    expect(issuesOf(document, { min: 1, max: 26.9 }).issues).toHaveLength(1);
  });
});
