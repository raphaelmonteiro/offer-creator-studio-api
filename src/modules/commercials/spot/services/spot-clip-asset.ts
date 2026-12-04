import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
} from '../../../../shared/providers/provider-errors';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import { SettleInput } from '../domain/spot-ledger-rules';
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

/** Só a Hedra aceita o reenvio idempotente (mesma `Idempotency-Key`); o fal não deduplica (D48). */
export function isIdempotentProvider(provider: string): boolean {
  return provider === 'hedra';
}

const DEFINITIVE_REJECTION = /^HTTP (400|401|402|403|404|422)\b/;

/**
 * D48: o status prova que o estúdio NÃO enfileirou o envio (4xx definitivos 400/401/402/403/404/422,
 * ou saldo/chave). Só então a tomada volta a ser reenviável e a linha do ledger fecha `refused`.
 * 5xx, 429 sem marcador, timeout e rede são ambíguos: nunca provam recusa.
 */
export function submitRefusedForSure(err: unknown): boolean {
  if (!(err instanceof TerminalProviderError)) return false;
  if (err.code === PROVIDER_QUOTA_CODE || err.code === PROVIDER_AUTH_CODE) return true;
  return DEFINITIVE_REJECTION.test(err.message);
}

/** Fecha a linha do ledger de um submit recusado: `refused` (custo 0) quando provado, senão o padrão. */
export function submitFailureSettle(err: TerminalProviderError): SettleInput {
  return submitRefusedForSure(err)
    ? { result: 'refused', failureCode: err.code }
    : failureSettle(err);
}

/** Linha do asset `spot_clip` (fora do GC): o clipe conformado ao áudio, com a medida REAL da saída. */
export function clipAssetRow(args: {
  spot: Pick<McSpot, 'id' | 'userId' | 'title'>;
  version: Pick<McSpotVersion, 'id'>;
  candidate: Pick<McSpotCandidate, 'id' | 'round' | 'idx' | 'engineKey' | 'providerRequestId'>;
  fileUrl: string;
  file: Buffer;
  measured: { widthPx: number; heightPx: number; durationMs: number };
  /** `video/mp4` (o padrão) ou `video/webm`, o clipe com alfa do modo "Compor a peça". */
  mimeType?: 'video/mp4' | 'video/webm';
}): Partial<AnimationAsset> {
  const { spot, version, candidate, measured } = args;
  return {
    userId: spot.userId,
    kind: 'spot_clip' as const,
    status: 'ready' as const,
    name: `Tomada ${candidate.round}.${candidate.idx} — ${spot.title}`.slice(0, 120),
    origin: 'ai_generated' as const,
    fileUrl: args.fileUrl,
    mimeType: args.mimeType ?? 'video/mp4',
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

/** Único escritor de `meta.submitted` (D48): `true` = o envio pode ter saído; `false` = provado que não. */
export async function setSubmitted(
  executions: { patch(id: string, p: { meta: Record<string, unknown> }): Promise<void> },
  ctx: { execution: { id: string; meta: unknown } },
  value: boolean,
): Promise<void> {
  ctx.execution.meta = {
    ...(ctx.execution.meta as Record<string, unknown> | null),
    submitted: value,
  };
  await executions.patch(ctx.execution.id, { meta: ctx.execution.meta as Record<string, unknown> });
}

/**
 * fal não tem idempotência: submit já marcado e sem id gravado pode ter sido cobrado; sem reenvio
 * (`provider_response_lost`). Hedra reenvia com a mesma `Idempotency-Key`.
 */
export function assertNoLostFalSubmit(execution: { meta: unknown }, provider: string): void {
  const sent = (execution.meta as { submitted?: boolean } | null)?.submitted;
  if (sent && provider === 'fal') {
    throw new TerminalProviderError(
      'Submit sem resposta gravada: pode ter sido cobrado; sem reenvio',
      'provider_response_lost',
    );
  }
}
