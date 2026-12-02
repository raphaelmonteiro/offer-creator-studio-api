import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FalQueueClient,
  falRequestResponseUrl,
  falRequestStatusUrl,
} from '../../../../shared/providers/fal-queue.client';
import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
} from '../../../../shared/providers/provider-errors';
import { spotEngines } from '../domain/spot-engine-config';
import {
  SpotClipFile,
  SpotClipHandle,
  SpotClipProvider,
  SpotClipResult,
  SpotClipState,
  SpotClipSubmitInput,
  SpotClipUploads,
} from '../domain/spot-clip-provider';
import { SpotEngineCapability } from '../domain/spot-engines';

/**
 * Motor premium: OmniHuman 2.0 no fal (design 8.7). Corpo `{ image_url, audio_url, prompt? }`: o
 * esquema lido em 31/10/2026 (OpenAPI do endpoint, leitura gratuita) NÃO tem campo de resolução,
 * então nada de resolução é enviado (D4). Só roda com `MC_SPOT_PREMIUM_ENABLED=true`; fora disso
 * recusa antes de qualquer chamada (o planejador já recusa antes, esta é a segunda barreira).
 * Custo: `x-fal-billable-units` × tarifa, SEMPRE estimativa até o painel do fal ser conferido.
 */
@Injectable()
export class SpotOmniHumanAdapter implements SpotClipProvider {
  readonly engineKey = 'omnihuman_v2' as const;
  private readonly logger = new Logger(SpotOmniHumanAdapter.name);

  constructor(
    private readonly fal: FalQueueClient,
    private readonly config: ConfigService,
  ) {}

  private engine(): SpotEngineCapability {
    const engine = spotEngines().omnihuman_v2;
    if (!engine.enabled) {
      throw new TerminalProviderError(
        'Premium desligado (MC_SPOT_PREMIUM_ENABLED)',
        'spot_tier_unavailable',
      );
    }
    return engine;
  }

  /** O OmniHuman não consulta saldo antes (o fal recusa com 403 de saldo, classificado como `quota`). */
  async balanceUsd(): Promise<number | null> {
    return null;
  }

  async upload(files: { image: SpotClipFile; audio: SpotClipFile }): Promise<SpotClipUploads> {
    this.engine();
    if (!this.config.get<string>('FAL_API_KEY')) {
      throw new TerminalProviderError('FAL_API_KEY não configurada', PROVIDER_AUTH_CODE);
    }
    return { imageUrl: await this.fileUrl(files.image), audioUrl: await this.fileUrl(files.audio) };
  }

  async submit(input: SpotClipSubmitInput): Promise<SpotClipHandle> {
    const engine = this.engine();
    if (!this.config.get<string>('FAL_API_KEY')) {
      throw new TerminalProviderError('FAL_API_KEY não configurada', PROVIDER_AUTH_CODE);
    }
    const body: Record<string, unknown> = {
      image_url: input.uploads.imageUrl,
      audio_url: input.uploads.audioUrl,
    };
    if (input.prompt) body.prompt = input.prompt;
    const submitted = await this.fal.submit(engine.model, body);
    return { requestId: submitted.requestId };
  }

  async status(handle: SpotClipHandle): Promise<SpotClipState> {
    const { status } = await this.fal.status(
      falRequestStatusUrl(this.engine().model, handle.requestId),
    );
    return status === 'COMPLETED' ? 'completed' : 'in_progress';
  }

  async result(handle: SpotClipHandle): Promise<SpotClipResult> {
    const engine = this.engine();
    const { body, billableUnits } = await this.fal.resultWithMeta<{
      video?: { url?: string };
      duration?: number;
    }>(falRequestResponseUrl(engine.model, handle.requestId));
    const url = body.video?.url;
    if (!url) {
      throw new TerminalProviderError(
        'Job COMPLETED mas a resposta não contém video.url',
        'invalid_provider_output',
      );
    }
    const usd =
      billableUnits == null ? null : Math.round(billableUnits * engine.usdPerS * 1e6) / 1e6;
    return {
      videoUrl: url,
      durationMs: typeof body.duration === 'number' ? Math.round(body.duration * 1000) : null,
      width: null,
      height: null,
      costUsd: usd,
      billableUnits,
      costSource: usd == null ? 'tariff' : 'billable_units',
    };
  }

  cancel(handle: SpotClipHandle): Promise<boolean> {
    return this.fal.cancel(falRequestResponseUrl(this.engine().model, handle.requestId));
  }

  /**
   * URL de leitura da entrada: storage do fal (como o bake-off); se o upload falhar por motivo
   * que não é saldo/chave, cai no data URI (o endpoint aceita). Saldo e chave sobem como estão.
   */
  private async fileUrl(file: SpotClipFile): Promise<string> {
    try {
      return await this.fal.uploadFile(file);
    } catch (err) {
      const code = (err as TerminalProviderError).code;
      if (code === PROVIDER_QUOTA_CODE || code === PROVIDER_AUTH_CODE) throw err;
      this.logger.warn(
        `Upload ao storage do fal falhou (${(err as Error).message}); usando data URI`,
      );
      return `data:${file.mime};base64,${file.data.toString('base64')}`;
    }
  }
}
