import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpProviderBase } from './http-provider.base';
import {
  providerErrorFromResponse,
  TerminalProviderError,
  TransientProviderError,
} from './provider-errors';

const FAL_QUEUE_DEFAULT_BASE_URL = 'https://queue.fal.run';

/** Base da fila fal; `FAL_QUEUE_BASE_URL` troca por um fal falso (QA, change spot-ator-unico 0.5). */
function falQueueBaseUrl(): string {
  return (process.env.FAL_QUEUE_BASE_URL?.trim() || FAL_QUEUE_DEFAULT_BASE_URL).replace(/\/$/, '');
}

/**
 * App da fila fal a partir do id do modelo: `owner/alias` (dois primeiros
 * segmentos). Os subcaminhos do modelo (`ai-avatar/v2/pro`, `lip-sync/
 * image-to-video`) são rotas DENTRO do app e NÃO entram nas URLs de
 * status/resultado — o fal responde `.../fal-ai/kling-video/requests/{id}`
 * para `fal-ai/kling-video/ai-avatar/v2/pro`; a URL com o subcaminho devolve
 * 405 vazio (foi o que derrubou o poll reposto pelo watchdog em produção).
 */
export function falQueueAppId(model: string): string {
  const parts = model
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.slice(0, 2).join('/');
}

/** URL de status de um request da fila fal, reconstruída de modelo + request_id. */
export function falRequestStatusUrl(model: string, requestId: string): string {
  return `${falQueueBaseUrl()}/${falQueueAppId(model)}/requests/${requestId}/status`;
}

/** URL de resultado de um request da fila fal, reconstruída de modelo + request_id. */
export function falRequestResponseUrl(model: string, requestId: string): string {
  return `${falQueueBaseUrl()}/${falQueueAppId(model)}/requests/${requestId}`;
}

/** Prazo do PUT ao storage do fal (imagem/áudio de poucos MB). */
export const FAL_UPLOAD_TIMEOUT_MS = 60_000;

const FAL_STORAGE_DEFAULT_BASE_URL = 'https://rest.alpha.fal.ai';

/** Base do storage do fal; `FAL_STORAGE_BASE_URL` troca por um fal falso (QA). */
function falStorageBaseUrl(): string {
  return (process.env.FAL_STORAGE_BASE_URL?.trim() || FAL_STORAGE_DEFAULT_BASE_URL).replace(
    /\/$/,
    '',
  );
}

/** Estados da fila fal (docs oficiais) — qualquer outro valor é tratado como desconhecido. */
export type FalQueueStatus = 'IN_QUEUE' | 'IN_PROGRESS' | 'COMPLETED';

export interface FalSubmitResult {
  requestId: string;
  statusUrl: string;
  responseUrl: string;
}

export interface FalStatusResult {
  status: FalQueueStatus;
  queuePosition?: number;
}

/**
 * Cliente GENÉRICO da fila fal.ai (plano-comerciais §5.2 — Kling/Seedance via
 * fal): submit em `POST {base}/{model}`, polling em `status_url`, resultado em
 * `response_url`, sempre com `Authorization: Key FAL_API_KEY`. Diferente do
 * FalKlingProvider do animations (modelo fixo), este recebe o modelo por
 * chamada — é a base dos steps de vídeo do commercials (B1b). Classificação de
 * erro herdada do HttpProviderBase (429/5xx transient; 4xx terminal); a
 * resposta COMPLETED sem vídeo é erro de VALIDAÇÃO terminal
 * (`invalid_provider_output`) — nunca re-tentar, o job do provider já acabou.
 */
@Injectable()
export class FalQueueClient extends HttpProviderBase {
  protected readonly logger = new Logger(FalQueueClient.name);

  constructor(private readonly config: ConfigService) {
    super();
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Key ${this.config.get('FAL_API_KEY')}`,
      'Content-Type': 'application/json',
    };
  }

  /** Submete um job; as URLs de status/resultado vêm da resposta (fallback: montadas do request_id). */
  async submit(model: string, input: Record<string, unknown>): Promise<FalSubmitResult> {
    const res = await this.request<{
      request_id: string;
      status_url?: string;
      response_url?: string;
    }>(`${falQueueBaseUrl()}/${model}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(input),
    });
    if (!res.request_id) {
      throw new TerminalProviderError(
        'Submit aceito mas sem request_id na resposta',
        'invalid_provider_output',
      );
    }
    return {
      requestId: res.request_id,
      statusUrl: res.status_url ?? falRequestStatusUrl(model, res.request_id),
      responseUrl: res.response_url ?? falRequestResponseUrl(model, res.request_id),
    };
  }

  /**
   * Envia um arquivo ao storage do fal (initiate + PUT, gratuito) e devolve a URL de leitura para o
   * submit. Mesmo caminho do bake-off. Quem chama decide o que fazer se falhar (ex.: data URI).
   */
  async uploadFile(file: { data: Buffer; filename: string; mime: string }): Promise<string> {
    const init = await this.request<{ upload_url?: string; file_url?: string }>(
      `${falStorageBaseUrl()}/storage/upload/initiate?storage_type=fal-cdn-v3`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ content_type: file.mime, file_name: file.filename }),
      },
    );
    if (!init.upload_url || !init.file_url) {
      throw new TerminalProviderError(
        'Upload do fal sem upload_url/file_url',
        'invalid_provider_output',
      );
    }
    // PUT com prazo (R14): um storage pendurado não pode travar o worker sem limite
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FAL_UPLOAD_TIMEOUT_MS);
    try {
      const put = await fetch(init.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': file.mime },
        body: new Blob([new Uint8Array(file.data)], { type: file.mime }),
        signal: controller.signal,
      }).catch((err: Error) => {
        throw new TransientProviderError(
          controller.signal.aborted
            ? `Upload do fal excedeu ${FAL_UPLOAD_TIMEOUT_MS / 1000}s`
            : `Falha de rede no upload do fal: ${err.message}`,
        );
      });
      if (!put.ok) throw await providerErrorFromResponse(put);
      return init.file_url;
    } finally {
      clearTimeout(timer);
    }
  }

  async status(statusUrl: string): Promise<FalStatusResult> {
    const res = await this.request<{ status?: string; queue_position?: number }>(statusUrl, {
      headers: this.headers(),
    });
    if (res.status !== 'IN_QUEUE' && res.status !== 'IN_PROGRESS' && res.status !== 'COMPLETED') {
      throw new TerminalProviderError(
        `Status desconhecido da fila fal: ${res.status ?? 'ausente'}`,
        'invalid_provider_output',
      );
    }
    return { status: res.status, queuePosition: res.queue_position };
  }

  /**
   * Pede o cancelamento de um request (`PUT {response_url}/cancel`) — melhor esforço: para o job caro que
   * o poll abandonou por timeout. Nunca lança (já concluído, 4xx e falha de rede são esperados).
   * @returns true se o fal aceitou o pedido.
   */
  async cancel(responseUrl: string): Promise<boolean> {
    try {
      await this.request(`${responseUrl.replace(/\/$/, '')}/cancel`, {
        method: 'PUT',
        headers: this.headers(),
      });
      return true;
    } catch (err) {
      this.logger.warn(`Cancelamento do request fal não aceito: ${(err as Error).message}`);
      return false;
    }
  }

  /** Resultado cru (JSON) — para modelos cujo output não é vídeo. */
  async result<T = Record<string, unknown>>(responseUrl: string): Promise<T> {
    return this.request<T>(responseUrl, { headers: this.headers() });
  }

  /**
   * Resultado cru + unidades faturáveis do cabeçalho `x-fal-billable-units` (null quando ausente
   * ou ilegível). `result()` segue igual; esta variante serve ao custo por chamada.
   */
  async resultWithMeta<T = Record<string, unknown>>(
    responseUrl: string,
  ): Promise<{ body: T; billableUnits: number | null }> {
    const { body, headers } = await this.requestWithMeta<T>(responseUrl, {
      headers: this.headers(),
    });
    const raw = headers.get('x-fal-billable-units');
    const units = raw == null || raw.trim() === '' ? NaN : Number(raw);
    return { body, billableUnits: Number.isFinite(units) ? units : null };
  }

  /**
   * Resultado de um modelo de VÍDEO: extrai `video.url` (formato fal para
   * Kling/Seedance). COMPLETED sem vídeo = erro de validação terminal — o
   * provider deu o job por concluído, re-tentar o download não muda nada.
   */
  async resultVideoUrl(responseUrl: string): Promise<string> {
    const res = await this.result<{ video?: { url?: string } }>(responseUrl);
    const url = res.video?.url;
    if (!url) {
      throw new TerminalProviderError(
        'Job COMPLETED mas a resposta não contém video.url',
        'invalid_provider_output',
      );
    }
    return url;
  }
}
