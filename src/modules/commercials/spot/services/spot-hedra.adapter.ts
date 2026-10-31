import { Injectable } from '@nestjs/common';
import { HedraClient, HedraJobFailedError } from '../../../../shared/providers/hedra.client';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { spotEngines } from '../domain/spot-engine-config';
import {
  SpotClipFailedError,
  SpotClipFile,
  SpotClipHandle,
  SpotClipProvider,
  SpotClipResult,
  SpotClipState,
  SpotClipSubmitInput,
  SpotClipUploads,
} from '../domain/spot-clip-provider';

/**
 * Motor econômico: Hedra Character-3 (design 8.4). Sobe imagem e áudio (`upload`, grátis), submete com
 * `Idempotency-Key` e lê o `cost` real do job. Hedra não tem endpoint de cancelamento (`cancel`
 * devolve false): job abandonado é conciliado por `GET /jobs/{id}`.
 */
@Injectable()
export class SpotHedraAdapter implements SpotClipProvider {
  readonly engineKey = 'hedra_c3' as const;

  constructor(private readonly hedra: HedraClient) {}

  balanceUsd(): Promise<number | null> {
    return this.hedra.balanceUsd();
  }

  async upload(files: { image: SpotClipFile; audio: SpotClipFile }): Promise<SpotClipUploads> {
    return {
      imageUrl: await this.hedra.uploadFile(files.image),
      audioUrl: await this.hedra.uploadFile(files.audio),
    };
  }

  async submit(input: SpotClipSubmitInput): Promise<SpotClipHandle> {
    if (!input.prompt || !input.aspectRatio || !input.resolution) {
      throw new TerminalProviderError(
        'A Hedra exige prompt, proporção e resolução',
        'invalid_input',
      );
    }
    const { jobId } = await this.hedra.submit({
      model: spotEngines().hedra_c3.model,
      startImageUrl: input.uploads.imageUrl,
      audioUrl: input.uploads.audioUrl,
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      idempotencyKey: input.idempotencyKey,
    });
    return { requestId: jobId };
  }

  async status(handle: SpotClipHandle): Promise<SpotClipState> {
    return (await this.hedra.status(handle.requestId)).state;
  }

  async result(handle: SpotClipHandle): Promise<SpotClipResult> {
    try {
      const job = await this.hedra.result(handle.requestId);
      return {
        videoUrl: job.output.url,
        durationMs: job.output.durationMs,
        width: job.output.width,
        height: job.output.height,
        costUsd: job.costUsd,
        billableUnits: null,
        costSource: job.costUsd == null ? 'tariff' : 'provider_reported',
      };
    } catch (err) {
      if (err instanceof HedraJobFailedError)
        throw new SpotClipFailedError(err.message, err.costUsd);
      throw err;
    }
  }

  async cancel(): Promise<boolean> {
    return false;
  }
}
