import { SpotRuleError } from './spot-errors';
import type { SpotComposeIssue } from './spot-compose-issue';

export const SPOT_COMPOSE_NOT_READY = 'SPOT_COMPOSE_NOT_READY';
export const SPOT_COMPOSE_DESCRIPTOR_CHANGED = 'SPOT_COMPOSE_DESCRIPTOR_CHANGED';
export const SPOT_TIER_CEILING_EXCEEDED = 'SPOT_TIER_CEILING_EXCEEDED';

/** A peça tem pendência que bloqueia (422): `details.issues` traz as que a criação recalculou. */
export const composeNotReady = (issues?: SpotComposeIssue[]): SpotRuleError =>
  new SpotRuleError(
    SPOT_COMPOSE_NOT_READY,
    'A peça tem pendências. Resolva-as para criar o vídeo.',
    issues ? { issues } : undefined,
  );

/** O hash do descritor que a tela mandou não é o do descritor salvo (422): a peça mudou depois da captura. */
export const composeDescriptorChanged = (): SpotRuleError =>
  new SpotRuleError(
    SPOT_COMPOSE_DESCRIPTOR_CHANGED,
    'A peça mudou depois da captura. Tente de novo.',
  );

/** A estimativa passa do teto da qualidade (422); o texto é o da pendência de mesmo código. */
export const tierCeilingExceeded = (issue: SpotComposeIssue): SpotRuleError =>
  new SpotRuleError(SPOT_TIER_CEILING_EXCEEDED, issue.message, { field: issue.field });
