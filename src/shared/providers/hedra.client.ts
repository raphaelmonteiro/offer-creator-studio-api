import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpProviderBase } from './http-provider.base';
import { PROVIDER_AUTH_CODE, TerminalProviderError } from './provider-errors';

const HEDRA_DEFAULT_BASE_URL = 'https://api.hedra.com/v3';
const UPLOAD_TIMEOUT_MS = 120_000;

export type HedraJobState = 'in_progress' | 'completed' | 'failed';

export interface HedraSubmitInput {
  model: string;
  startImageUrl: string;
  audioUrl: string;
  prompt: string;
  aspectRatio: string;
  resolution: string;
  /** Chave de idempotência (≤ 255): repetir o submit com a mesma chave não cobra de novo. */
  idempotencyKey: string;
}

export interface HedraJobOutput {
  url: string;
  durationMs: number | null;
  width: number | null;
  height: number | null;
}

export interface HedraJobResult {
  state: HedraJobState;
  /** `cost` do job em US$ (custo REAL informado pela Hedra); null quando ausente. */
  costUsd: number | null;
  currency: string | null;
  error: string | null;
  output: HedraJobOutput | null;
}

/** Job que a Hedra deu por falho (ou sem saída): terminal, mas o `cost` pode ter sido cobrado. */
export class HedraJobFailedError extends TerminalProviderError {
  constructor(
    message: string,
    public readonly costUsd: number | null,
  ) {
    super(message, 'provider_rejected');
  }
}

const FAILED_STATES = new Set(['FAILED', 'ERROR', 'CANCELED', 'CANCELLED']);

function stateOf(raw: unknown): HedraJobState {
  const value = typeof raw === 'string' ? raw.toUpperCase() : '';
  if (value === 'COMPLETED') return 'completed';
  return FAILED_STATES.has(value) ? 'failed' : 'in_progress';
}

/** `cost` vem como número (padrão) ou objeto (`amount`/`usd`/`total`, forma vista no bake-off). */
function costOf(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    return costOf(o.amount ?? o.usd ?? o.total ?? null);
  }
  return typeof raw === 'string' && raw.trim() !== '' ? costOf(Number(raw)) : null;
}

const numberOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/**
 * Cliente da API v3 da Hedra (design 8.4 da change spot-ator-unico): upload (`POST /files`,
 * não cobrado), submit com `Idempotency-Key`, status, resultado com o `cost` real do job e
 * saldo (`GET /balance`, gratuito). Autenticação `Authorization: Key ...`, como no bake-off.
 * Sobe sem a chave (nunca derruba o boot): a chamada falha com `provider_auth`. Erros HTTP
 * pela classificação única (402 e marcador de saldo = `quota`, 403 sem marcador =
 * `provider_auth`, 5xx/429 = transitório).
 */
@Injectable()
export class HedraClient extends HttpProviderBase {
  protected readonly logger = new Logger(HedraClient.name);

  constructor(private readonly config: ConfigService) {
    super();
  }

  private baseUrl(): string {
    return (
      this.config.get<string>('HEDRA_API_BASE_URL')?.trim() || HEDRA_DEFAULT_BASE_URL
    ).replace(/\/$/, '');
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const key = this.config.get<string>('HEDRA_API_KEY')?.trim();
    if (!key) {
      this.logger.warn('HEDRA_API_KEY não configurada: chamada à Hedra recusada');
      throw new TerminalProviderError('HEDRA_API_KEY não configurada', PROVIDER_AUTH_CODE);
    }
    return { Authorization: `Key ${key}`, ...extra };
  }

  /** Envia um arquivo (imagem ou áudio) e devolve a URL efêmera para o submit. Não é cobrado. */
  async uploadFile(file: { data: Buffer; filename: string; mime: string }): Promise<string> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.data)], { type: file.mime }), file.filename);
    const res = await this.request<{ url?: string }>(`${this.baseUrl()}/files`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: form,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
    if (!res.url) {
      throw new TerminalProviderError(
        'Upload aceito mas sem url na resposta',
        'invalid_provider_output',
      );
    }
    return res.url;
  }

  /** Submete o job (202 + `job_id`). A resposta perdida é reenviada com a MESMA chave. */
  async submit(input: HedraSubmitInput): Promise<{ jobId: string }> {
    const res = await this.request<{ job_id?: string }>(`${this.baseUrl()}/models/${input.model}`, {
      method: 'POST',
      headers: this.authHeaders({
        'Content-Type': 'application/json',
        'Idempotency-Key': input.idempotencyKey.slice(0, 255),
      }),
      body: JSON.stringify({
        input: {
          start_image: { source: 'url', url: input.startImageUrl },
          audio: { source: 'url', url: input.audioUrl },
          prompt: input.prompt,
          aspect_ratio: input.aspectRatio,
          resolution: input.resolution,
        },
      }),
    });
    if (!res.job_id) {
      throw new TerminalProviderError(
        'Submit aceito mas sem job_id na resposta',
        'invalid_provider_output',
      );
    }
    return { jobId: res.job_id };
  }

  async status(jobId: string): Promise<{ state: HedraJobState; raw: string }> {
    const res = await this.request<{ status?: string }>(`${this.baseUrl()}/jobs/${jobId}/status`, {
      headers: this.authHeaders(),
    });
    return { state: stateOf(res.status), raw: String(res.status ?? '') };
  }

  /**
   * Resultado do job com o `cost` real. Job `FAILED` ou concluído sem saída utilizável lança
   * `HedraJobFailedError` (terminal, `provider_rejected`) levando o `cost`, para o ledger
   * manter o custo de falha cobrada.
   */
  async result(jobId: string): Promise<HedraJobResult & { output: HedraJobOutput }> {
    const body = await this.request<Record<string, unknown>>(`${this.baseUrl()}/jobs/${jobId}`, {
      headers: this.authHeaders(),
    });
    const costUsd = costOf(body.cost);
    const state = stateOf(body.status);
    const first = (Array.isArray(body.outputs) ? body.outputs[0] : null) as Record<
      string,
      unknown
    > | null;
    if (state === 'failed') {
      throw new HedraJobFailedError(`Job da Hedra ${String(body.status)}`, costUsd);
    }
    if (state !== 'completed' || !first || stateOf(first.status) !== 'completed' || !first.url) {
      throw new HedraJobFailedError('Job da Hedra sem saída utilizável', costUsd);
    }
    return {
      state,
      costUsd,
      currency: typeof body.currency === 'string' ? body.currency : null,
      error: null,
      output: {
        url: String(first.url),
        durationMs: numberOrNull(first.duration_ms),
        width: numberOrNull(first.width),
        height: numberOrNull(first.height),
      },
    };
  }

  /** Saldo da carteira em US$ (gratuito); null quando a resposta não traz número. */
  async balanceUsd(): Promise<number | null> {
    const res = await this.request<{ balance?: unknown }>(`${this.baseUrl()}/balance`, {
      headers: this.authHeaders(),
    });
    return numberOrNull(res.balance);
  }
}
