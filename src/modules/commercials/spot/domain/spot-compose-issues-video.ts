import { composeIssue, SpotComposeIssueRule } from './spot-compose-issue';
import { composeSpeechOf } from './spot-compose-speech-of';
import { composeVideoCostOf } from './spot-compose-video-cost';
import { SPOT_TIER_CEILING_EXCEEDED } from './spot-compose-video-errors';

/**
 * A estimativa do vídeo passa do teto da qualidade (D-11): a mesma conta de `checkTierCeiling` que a criação refaz
 * (clipes das 2 tomadas mais a inspeção). Sem estimativa (sem oferta falada, fala fora de 15 a 30 s, qualidade
 * indisponível) não há o que passar: as pendências de cada caso já dizem o que falta.
 */
export const tierCeilingIssue: SpotComposeIssueRule = ({ document, tier, config }) => {
  const cost = composeVideoCostOf({
    tier,
    config,
    document,
    speech: composeSpeechOf(document, config),
  });
  if (!cost.overCeiling) return [];
  return [
    composeIssue(
      SPOT_TIER_CEILING_EXCEEDED,
      'O vídeo passa do limite da qualidade escolhida. Tire uma oferta falada ou encurte o texto da abertura ou do fechamento.',
      { field: 'tier' },
    ),
  ];
};
