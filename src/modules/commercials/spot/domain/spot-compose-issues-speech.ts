import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';
import { estimateComposedSpeechS } from './spot-compose-speech-estimate';

/** Fala acima do máximo de `spot.durationS` bloqueia (o custo cresce com a duração). Não há mínimo. */
export const durationOutOfRangeIssue: SpotComposeIssueRule = ({ document, config }) => {
  const { max } = config.durationS;
  if (estimateComposedSpeechS(document) <= max) return [];
  const block = composeBlocksOf(document, 'offers').find((candidate) => candidate.visible);
  return [
    composeIssue(
      'SPOT_DURATION_OUT_OF_RANGE',
      `A fala ficou com mais de ${max} s. Tire uma oferta ou encurte o texto da abertura ou do fechamento.`,
      { part: SPOT_COMPOSE_PARTS.offers, blockId: block?.id, field: 'speech' },
    ),
  ];
};
