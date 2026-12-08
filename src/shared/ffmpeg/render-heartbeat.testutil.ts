import {
  RENDER_REQUIREMENT_IDS,
  RenderRequirementId,
  summarizeRenderPreflight,
} from './render-preflight';
import { WorkerHeartbeat } from '../settings/worker-heartbeat.service';

/**
 * Batimento do worker com os sete requisitos passando, menos os que o caso derruba (o id com o motivo
 * que o worker publicaria). O dado que `CommercialsService.assertRenderAvailable`, o health e a
 * configuração leem.
 */
export function renderHeartbeat(
  failing: Partial<Record<RenderRequirementId, string>> = {},
): WorkerHeartbeat {
  const checks = RENDER_REQUIREMENT_IDS.map((id) =>
    failing[id] === undefined
      ? { id, ok: true, version: id }
      : { id, ok: false, version: null, detail: failing[id] },
  );
  return {
    at: new Date().toISOString(),
    pid: 1,
    render: summarizeRenderPreflight(checks, '2026-12-08T00:00:00.000Z'),
  };
}
