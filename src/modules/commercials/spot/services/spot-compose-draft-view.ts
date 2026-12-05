import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeIssue } from '../domain/spot-compose-issue';
import { composeSpeechOf, SpotComposeSpeechEstimate } from '../domain/spot-compose-speech-of';
import { composeVideoOf, SpotComposeVideoEstimate } from '../domain/spot-compose-video-of';
import type { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import type { SpotComposeDraftState } from './spot-compose-draft-state';

/** O que a conferência devolve: as pendências e as duas estimativas (a lista de rascunhos não traz nenhuma delas). */
export interface SpotComposeAssessmentView {
  issues: SpotComposeIssue[];
  canCreate: boolean;
  speech: SpotComposeSpeechEstimate;
  video: SpotComposeVideoEstimate;
}

/** A resposta de todas as rotas que devolvem um rascunho (nunca a entidade do ORM). */
export interface SpotComposeDraftView extends SpotComposeAssessmentView {
  id: string;
  title: string;
  tier: McSpotComposeDraft['tier'];
  preset: McSpotComposeDraft['preset'];
  revision: number;
  /** A hora do último salvamento (`updatedAt` da linha). */
  savedAt: Date;
  spotId: string | null;
  document: SpotComposeDescriptor;
  /** Fora de `document`, que segue igual ao guardado (a 62 hasheia `document`): o `url` da foto de cada card, por `galleryImageId`. */
  galleryImageUrls: Record<string, string>;
}

/**
 * O montador único das respostas de `POST /drafts`, `GET /drafts/:id`, `PUT /drafts/:id` e `POST /validate`: o
 * `speech` sai de `composeSpeechOf` e o `video` de `composeVideoOf`, nesta ordem (D-32, D-33).
 */
export function composeAssessmentView(
  input: { document: SpotComposeDescriptor; tier: McSpotComposeDraft['tier'] } & Pick<
    SpotComposeAssessmentView,
    'issues' | 'canCreate'
  >,
  config: SpotComposedConfig,
): SpotComposeAssessmentView {
  const speech = composeSpeechOf(input.document, config);
  return {
    issues: input.issues,
    canCreate: input.canCreate,
    speech,
    video: composeVideoOf({ tier: input.tier, config, document: input.document, speech }),
  };
}

/** A resposta de `POST /drafts`, `GET /drafts/:id` e `PUT /drafts/:id`: o rascunho, `galleryImageUrls` e a parte comum da conferência. */
export function composeDraftView(
  state: SpotComposeDraftState,
  config: SpotComposedConfig,
): SpotComposeDraftView {
  const { draft } = state;
  return {
    id: draft.id,
    title: draft.title,
    tier: draft.tier,
    preset: draft.preset,
    revision: draft.revision,
    savedAt: draft.updatedAt,
    spotId: draft.spotId,
    document: draft.document,
    galleryImageUrls: state.galleryImageUrls,
    ...composeAssessmentView({ ...state, document: draft.document, tier: draft.tier }, config),
  };
}
