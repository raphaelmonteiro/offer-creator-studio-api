import { computeContentHash } from '../../domain/input-hash';
import { SpotDocument } from './spot-document';

/** Versão do compilador: mudar a regra de compilação invalida os `compiled` antigos. */
export const SPOT_COMPILER_VERSION = 1;

export interface SpotCompiledBeat {
  beatId: string;
  ttsAssetId: string;
  /** Texto enviado ao TTS (com léxico). */
  ttsText: string;
  startMs: number;
  endMs: number;
  speechStartMs: number;
  speechEndMs: number;
  durationMs: number;
  spokenCheck: null | { priceOk: boolean | null; nameOk: boolean | null; heard: string };
}

export interface SpotCompiledWarning {
  code: string;
  beatId?: string;
  message: string;
  details?: Record<string, unknown>;
}

/** `mc_spot_versions.compiled` (design 10.4). */
export interface SpotCompiled {
  compileHash: string;
  compilerVersion: number;
  audioAssetId: string;
  totalMs: number;
  beats: SpotCompiledBeat[];
  highlights: Array<{ coverageRegionIds: string[]; fromMs: number; toMs: number }>;
  warnings: SpotCompiledWarning[];
  engine: {
    key: string;
    model: string;
    resolution: string | null;
    aspectRatio: string | null;
    requestAudioMs: number;
  } | null;
}

/**
 * Hash do que determina o roteiro compilado: o documento inteiro (beats, voz, léxico, região,
 * cobertura) e a versão do compilador. Mesmo hash = nada a refazer (prepare idempotente).
 */
export function computeCompileHash(document: SpotDocument): string {
  // `coverage.characterBox` é metadado de detecção gravado sem subir a revisão (D53), não insumo
  // do roteiro: fora do hash, o `prepare` repetido segue idempotente depois da detecção.
  const coverage = { ...document.coverage };
  delete coverage.characterBox;
  return computeContentHash({
    compilerVersion: SPOT_COMPILER_VERSION,
    document: { ...document, coverage } as unknown as Record<string, unknown>,
  });
}
