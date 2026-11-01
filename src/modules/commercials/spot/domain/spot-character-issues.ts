import { SpotBox } from './spot-document';
import { SpotCharacterIssue } from './spot-region';
import { SpotRuleError, spotErrorToHttp } from './spot-errors';

/** Só os campos do contrato (rota 7): sem `blocks` nem outros `details` internos. */
function toCharacterIssue(
  message: string,
  details: Partial<SpotCharacterIssue>,
  requested: SpotBox,
): SpotCharacterIssue {
  return {
    code: 'CHARACTER_UNCOVERED',
    reason: 'CHARACTER_UNCOVERED',
    message,
    ...(details.characterBox ? { characterBox: details.characterBox } : {}),
    ...(details.initial ? { initial: details.initial } : {}),
    ...(details.margin ? { margin: details.margin } : {}),
    requested,
    ...(details.suggested === undefined ? {} : { suggested: details.suggested }),
  };
}

/**
 * Roda as conferências do personagem e converte cada recusa `CHARACTER_UNCOVERED` em `issue`
 * (nunca 422); qualquer outro erro sobe como a rota o trata.
 */
export function collectCharacterIssues(
  checks: Array<() => void>,
  region: SpotBox,
): SpotCharacterIssue[] {
  const issues: SpotCharacterIssue[] = [];
  for (const check of checks) {
    try {
      check();
    } catch (err) {
      if (!(err instanceof SpotRuleError) || err.code !== 'SPOT_REGION_INVALID') {
        throw spotErrorToHttp(err);
      }
      const details = err.details as Partial<SpotCharacterIssue>;
      if (details.reason === 'CHARACTER_UNCOVERED') {
        issues.push(toCharacterIssue(err.message, details, region));
      }
    }
  }
  return issues;
}
