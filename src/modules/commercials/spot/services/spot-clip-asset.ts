import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';

/**
 * `spot-<executionId>`: a mesma chave em toda reentrega, nunca uma chave nova (a Hedra deduplica o
 * POST aceito cuja resposta se perdeu). O `retry` só reenfileira tomada sem envio registrado.
 */
export function idempotencyKeyFor(execution: { id: string }): string {
  return `spot-${execution.id}`.slice(0, 255);
}

/** Linha do asset `spot_clip` (fora do GC): o clipe conformado ao áudio, com a medida REAL da saída. */
export function clipAssetRow(args: {
  spot: Pick<McSpot, 'id' | 'userId' | 'title'>;
  version: Pick<McSpotVersion, 'id'>;
  candidate: Pick<McSpotCandidate, 'id' | 'round' | 'idx' | 'engineKey' | 'providerRequestId'>;
  fileUrl: string;
  file: Buffer;
  measured: { widthPx: number; heightPx: number; durationMs: number };
}): Partial<AnimationAsset> {
  const { spot, version, candidate, measured } = args;
  return {
    userId: spot.userId,
    kind: 'spot_clip' as const,
    status: 'ready' as const,
    name: `Tomada ${candidate.round}.${candidate.idx} — ${spot.title}`.slice(0, 120),
    origin: 'ai_generated' as const,
    fileUrl: args.fileUrl,
    mimeType: 'video/mp4',
    fileSize: String(args.file.length),
    durationMs: measured.durationMs,
    width: measured.widthPx,
    height: measured.heightPx,
    metadata: {
      spotId: spot.id,
      versionId: version.id,
      candidateId: candidate.id,
      engine: candidate.engineKey,
      providerRequestId: candidate.providerRequestId,
    },
  };
}
