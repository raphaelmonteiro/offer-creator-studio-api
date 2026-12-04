import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';
import { composedSpeechLines } from './spot-compose-speech';
import { estimateComposedSpeechS } from './spot-compose-speech-estimate';

/**
 * Fala fora de `spot.durationS` é pendência (D-9): só entra com ao menos uma oferta falada visível (sem ela vale
 * `SPOT_COMPOSE_SPOKEN_OFFER_MISSING`). Os limites e a conta são os do `speech` das respostas.
 */
export const durationOutOfRangeIssue: SpotComposeIssueRule = ({ document, config }) => {
  if (!composedSpeechLines(document).some((line) => line.kind === 'offer')) return [];
  const { min, max } = config.durationS;
  const estimatedS = estimateComposedSpeechS(document);
  const block = composeBlocksOf(document, 'offers').find((candidate) => candidate.visible);
  const where = { part: SPOT_COMPOSE_PARTS.offers, blockId: block?.id, field: 'speech' };
  if (estimatedS < min) {
    return [
      composeIssue(
        'SPOT_DURATION_OUT_OF_RANGE',
        `A fala ficou com menos de ${min} s. Acrescente uma oferta ou alongue o texto da abertura ou do fechamento.`,
        where,
      ),
    ];
  }
  if (estimatedS > max) {
    return [
      composeIssue(
        'SPOT_DURATION_OUT_OF_RANGE',
        `A fala ficou com mais de ${max} s. Tire uma oferta ou encurte o texto da abertura ou do fechamento.`,
        where,
      ),
    ];
  }
  return [];
};
