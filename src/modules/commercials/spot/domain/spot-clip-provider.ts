import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import type { SpotEngineKey } from './spot-engines';

/** Arquivo de entrada de um clipe (imagem de contexto ou áudio emendado). */
export interface SpotClipFile {
  data: Buffer;
  filename: string;
  mime: string;
}

/**
 * URLs de entrada JÁ enviadas ao fornecedor (`upload`). A 1.9 persiste isto na execução: numa
 * reentrega o `submit` leva o MESMO corpo com a mesma `Idempotency-Key` (R8 da revisão).
 */
export interface SpotClipUploads {
  imageUrl: string;
  audioUrl: string;
}

export interface SpotClipSubmitInput {
  /** `spot-<executionId>[-<candidato>]` (≤ 255): reenvio seguro quando o fornecedor aceita. */
  idempotencyKey: string;
  uploads: SpotClipUploads;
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

/**
 * Clipe terminal sem vídeo (job falho): leva o custo, que pode ter sido cobrado. É um
 * `TerminalProviderError` (`provider_rejected`): quem trata "terminal = não tentar de novo" (o padrão
 * dos processors) nunca repete uma chamada paga por engano (R9 da revisão).
 */
export class SpotClipFailedError extends TerminalProviderError {
  constructor(
    message: string,
    readonly costUsd: number | null,
  ) {
    super(message, 'provider_rejected');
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
  /** Sobe imagem e áudio (grátis). Separado do `submit` para a 1.9 persistir as URLs e reenviar o mesmo corpo. */
  upload(files: { image: SpotClipFile; audio: SpotClipFile }): Promise<SpotClipUploads>;
  submit(input: SpotClipSubmitInput): Promise<SpotClipHandle>;
  status(handle: SpotClipHandle): Promise<SpotClipState>;
  result(handle: SpotClipHandle): Promise<SpotClipResult>;
  /** Melhor esforço; false quando o motor não cancela (Hedra) ou já concluiu. */
  cancel(handle: SpotClipHandle): Promise<boolean>;
}
