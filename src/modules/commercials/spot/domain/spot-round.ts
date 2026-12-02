import { SpotPreset } from './spot-document';
import { SpotEngineKey } from './spot-engines';
import { SPOT_CANDIDATES_PER_ROUND, SpotEnginePlan } from './spot-planner';
import { candidateSeed, presetVariantIndex, presetVariantLabel } from './spot-presets';

/** Linha de candidato de uma rodada (pendente; o prompt efetivo é gravado quando o recorte existe). */
export interface RoundCandidateSpec {
  round: number;
  idx: number;
  engineKey: SpotEngineKey;
  engineModel: string;
  resolution: string | null;
  aspectRatio: string | null;
  seed: number | null;
  /** `apresenta/v2`: preset + variante de prompt. */
  variant: string;
  variantIndex: number;
}

/**
 * Os N=2 candidatos de uma rodada (design 8.9): variantes `2r + idx` do preset e, em motor com
 * `seed.supported`, seed por (versão, rodada, tomada). As duas tomadas diferem por variante e/ou
 * seed: nunca regeram o mesmo input.
 */
export function buildRoundCandidates(args: {
  versionId: string;
  round: number;
  preset: SpotPreset;
  plan: Pick<SpotEnginePlan, 'engine' | 'resolution' | 'aspectRatio'>;
}): RoundCandidateSpec[] {
  const { plan } = args;
  return Array.from({ length: SPOT_CANDIDATES_PER_ROUND }, (_, idx) => {
    const variantIndex = presetVariantIndex(args.round, idx);
    return {
      round: args.round,
      idx,
      engineKey: plan.engine.key,
      engineModel: plan.engine.model,
      resolution: plan.resolution,
      aspectRatio: plan.aspectRatio,
      seed: plan.engine.seed.supported ? candidateSeed(args.versionId, args.round, idx) : null,
      variant: presetVariantLabel(args.preset, variantIndex),
      variantIndex,
    };
  });
}
