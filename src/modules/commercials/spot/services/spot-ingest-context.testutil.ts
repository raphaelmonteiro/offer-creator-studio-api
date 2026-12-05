import type { SpotClipComposed } from '../domain/spot-clip-composed';
import type { SpotDocument } from '../domain/spot-document';
import { ClipContext } from './spot-clip-candidate.service';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';

/**
 * O contexto da tomada para os specs de ingest com ffmpeg real: `totalMs` do áudio do plano (2000), `region` da arte (a de
 * `spotDocFixture`), as razões que o motor aceita (`['1:1']`) e `composed` só no modo "Compor a peça".
 */
export function ingestContext(
  over: {
    totalMs?: number;
    region?: SpotDocument['region'];
    aspectRatios?: string[];
    composed?: SpotClipComposed;
  } = {},
): ClipContext {
  const { totalMs = 2000, region, aspectRatios = ['1:1'], composed } = over;
  return {
    spot: { id: 's', userId: 'u' },
    version: { id: 'v' },
    compiled: compiledFixture(totalMs),
    document: spotDocFixture(region ? { region } : {}),
    candidate: { id: 'c' },
    execution: { id: 'e', attempt: 1 },
    engine: { aspectRatios },
    ...(composed ? { composed } : {}),
  } as never as ClipContext;
}
