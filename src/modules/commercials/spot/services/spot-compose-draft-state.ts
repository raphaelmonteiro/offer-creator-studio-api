import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeIssue } from '../domain/spot-compose-issue';
import { composeIssuesOf } from '../domain/spot-compose-issue-rules';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import type { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';

/** O rascunho gravado com as pendências recalculadas agora (as rotas montam a resposta a partir disto). */
export interface SpotComposeDraftState {
  draft: McSpotComposeDraft;
  issues: SpotComposeIssue[];
  canCreate: boolean;
  /** O `url` de cada foto dos cards que existe na galeria, por `galleryImageId` (a resposta o leva ao lado de `document`). */
  galleryImageUrls: Record<string, string>;
}

/** O estado do rascunho a partir do contexto carregado e das referências que faltam (`[]` depois de validar). */
export function composeDraftState(
  draft: McSpotComposeDraft,
  loaded: SpotComposeRuleContext,
  config: SpotComposedConfig,
  missingRefs: SpotComposeMissingRef[] = [],
): SpotComposeDraftState {
  const result = composeIssuesOf({
    ...loaded,
    document: draft.document,
    tier: draft.tier,
    preset: draft.preset,
    config,
    missingRefs,
  });
  return { draft, ...result, galleryImageUrls: Object.fromEntries(loaded.galleryUrls) };
}
