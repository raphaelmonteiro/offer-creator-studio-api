import type { SpotComposeIssue } from './spot-compose-issue';
import {
  composeNotReady,
  SPOT_TIER_CEILING_EXCEEDED,
  tierCeilingExceeded,
} from './spot-compose-video-errors';

/**
 * As pendências que bloqueiam a criação (422 `SPOT_COMPOSE_NOT_READY`, com a lista em `details.issues`), menos a do teto da
 * qualidade: ela tem o próprio erro e a própria posição na ordem de D-16 (a última), e o `SPOT_COMPOSE_TIER_UNAVAILABLE`
 * da qualidade desligada continua aqui, antes da checagem de `SPOT_TIER_UNAVAILABLE`.
 */
export function assertNoBlockingIssues(issues: SpotComposeIssue[]): void {
  const blocking = issues.filter(
    (issue) => issue.blocksCreate && issue.code !== SPOT_TIER_CEILING_EXCEEDED,
  );
  if (blocking.length > 0) throw composeNotReady(blocking);
}

/** O teto da qualidade: a pendência `SPOT_TIER_CEILING_EXCEEDED` que a conta do rascunho já calculou vira o 422 do mesmo código. */
export function assertUnderCeiling(issues: SpotComposeIssue[]): void {
  const issue = issues.find((item) => item.code === SPOT_TIER_CEILING_EXCEEDED);
  if (issue) throw tierCeilingExceeded(issue);
}
