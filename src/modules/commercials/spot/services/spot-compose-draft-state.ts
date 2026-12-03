import type { SpotComposeIssue } from '../domain/spot-compose-issue';
import type { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';

/** O rascunho gravado com as pendências recalculadas agora (as rotas montam a resposta a partir disto). */
export interface SpotComposeDraftState {
  draft: McSpotComposeDraft;
  issues: SpotComposeIssue[];
  canCreate: boolean;
}
