import {
  RENDER_REQUIREMENT_IDS,
  RenderRequirementCheck,
  RenderRequirementId,
} from './render-preflight';

/**
 * As checagens dos sete requisitos passando, menos os que o caso derruba (o id com o motivo que o
 * worker publicaria). Base dos specs do preflight, do heartbeat, do health e dos gates.
 */
export function renderRequirementChecks(
  failing: Partial<Record<RenderRequirementId, string>> = {},
): RenderRequirementCheck[] {
  return RENDER_REQUIREMENT_IDS.map((id) =>
    failing[id] === undefined
      ? { id, ok: true, version: id }
      : { id, ok: false, version: null, detail: failing[id] },
  );
}
