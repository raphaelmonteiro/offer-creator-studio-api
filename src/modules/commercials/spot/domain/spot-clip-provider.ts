import type { SpotEngineKey } from './spot-engines';

/** Arquivo de entrada de um clipe (imagem de contexto ou áudio emendado). */
export interface SpotClipFile {
  data: Buffer;
  filename: string;
  mime: string;
}

export interface SpotClipSubmitInput {
  /** `spot-<executionId>[-<candidato>]` (≤ 255): reenvio seguro quando o fornecedor aceita. */
  idempotencyKey: string;
  image: SpotClipFile;
  audio: SpotClipFile;
  /** Só enviado por motor com prompt (o planejador decide). */
  prompt: string | null;
  /** Razão suportada mais próxima da região; null = o motor escolhe pela imagem. */
  aspectRatio: string | null;
  /** null = o motor não tem o campo (OmniHuman 2.0): NÃO é enviado. */
  resolution: string | null;
  seed: number | null;
}

/** O que a 1.9 persiste em `providerRequestId` para retomar o poll e o fetch. */
export interface SpotClipHandle {
  requestId: string;
}

export type SpotClipState = 'in_progress' | 'completed' | 'failed';

export interface SpotClipResult {
  videoUrl: string;
  /** Duração devolvida pelo fornecedor (a medida real é do ingest, 1.10). */
  durationMs: number | null;
  width: number | null;
  height: number | null;
  /** US$ para o ledger: Hedra = `cost` do job; fal = unidades × tarifa (estimativa). */
  costUsd: number | null;
  billableUnits: number | null;
  costSource: 'provider_reported' | 'billable_units' | 'tariff';
}

/** Clipe terminal sem vídeo (job falho): leva o custo, que pode ter sido cobrado. */
export class SpotClipFailedError extends Error {
  readonly code = 'provider_rejected';
  constructor(
    message: string,
    readonly costUsd: number | null,
  ) {
    super(message);
  }
}

/**
 * Porta do motor de clipe do `spot` (design 8.4 a 8.8): Hedra, OmniHuman 2.0 e o falso
 * (`MC_SPOT_ENGINE_MOCK`). A 1.9 só conhece esta interface; erros de fornecedor saem como
 * `TransientProviderError`/`TerminalProviderError` (classificação única).
 */
export interface SpotClipProvider {
  readonly engineKey: SpotEngineKey;
  /** Saldo em US$ para o pré-cheque (Hedra); null = motor sem consulta de saldo. */
  balanceUsd(): Promise<number | null>;
  submit(input: SpotClipSubmitInput): Promise<SpotClipHandle>;
  status(handle: SpotClipHandle): Promise<SpotClipState>;
  result(handle: SpotClipHandle): Promise<SpotClipResult>;
  /** Melhor esforço; false quando o motor não cancela (Hedra) ou já concluiu. */
  cancel(handle: SpotClipHandle): Promise<boolean>;
}
