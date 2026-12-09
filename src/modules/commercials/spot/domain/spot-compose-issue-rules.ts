import {
  characterCoversIssue,
  characterCutoutFailedIssue,
  cutLooseIssue,
} from './spot-character-issue-rules';
import { characterGoneIssue, clientGoneIssue, imageGoneIssue } from './spot-compose-issues-refs';
import {
  cardPhotoMissingIssue,
  cardsLimitIssue,
  spokenLimitIssue,
} from './spot-compose-issues-limits';
import { emptyTextIssues, headerLogoIssues } from './spot-compose-header-footer-issues';
import { cardCoveredIssue } from './spot-compose-issues-covered';
import { tierCeilingIssue } from './spot-compose-issues-video';
import { durationOutOfRangeIssue } from './spot-compose-issues-speech';
import {
  characterHiddenIssue,
  characterMissingIssue,
  speechMissingIssue,
} from './spot-compose-issues-presence';
import { backgroundGoneIssue } from './spot-compose-issues-background';
import { presetUnavailableIssue, tierUnavailableIssue } from './spot-compose-issues-setup';
import type {
  SpotComposeIssue,
  SpotComposeIssueInput,
  SpotComposeIssueRule,
} from './spot-compose-issue';

/**
 * Regras de pendência (ponto de extensão D-24): o que ainda falta para criar o vídeo, sem impedir de guardar o rascunho.
 * A ordem da lista é a ordem das pendências na resposta; as changes 58 a 61 acrescentam as delas aqui.
 */
export const SPOT_COMPOSE_ISSUE_RULES: readonly SpotComposeIssueRule[] = [
  characterMissingIssue,
  speechMissingIssue,
  characterHiddenIssue,
  imageGoneIssue,
  clientGoneIssue,
  headerLogoIssues,
  emptyTextIssues,
  characterGoneIssue,
  tierUnavailableIssue,
  presetUnavailableIssue,
  cardsLimitIssue,
  cardPhotoMissingIssue,
  spokenLimitIssue,
  backgroundGoneIssue,
  durationOutOfRangeIssue,
  cardCoveredIssue,
  cutLooseIssue,
  characterCoversIssue,
  characterCutoutFailedIssue,
  tierCeilingIssue,
];

/** As pendências do rascunho e se o vídeo pode ser criado (nenhuma pendência bloqueia). Pura. */
export function composeIssuesOf(input: SpotComposeIssueInput): {
  issues: SpotComposeIssue[];
  canCreate: boolean;
} {
  const issues = SPOT_COMPOSE_ISSUE_RULES.flatMap((rule) => rule(input));
  return { issues, canCreate: !issues.some((issue) => issue.blocksCreate) };
}
