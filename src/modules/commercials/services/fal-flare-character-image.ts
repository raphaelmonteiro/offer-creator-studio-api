import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FalQueueClient } from '../../../shared/providers/fal-queue.client';
import { GeminiGenerateImageParams } from '../../../shared/providers/gemini-image.provider';
import {
  PROVIDER_AUTH_CODE,
  TerminalProviderError,
  TransientProviderError,
} from '../../../shared/providers/provider-errors';
import { falImageUsage } from '../domain/mc-character-image';
import type { CharacterImageProvider, CharacterImageResult } from '../domain/mc-character-image';
import { isAllowedFalVideoUrl } from '../domain/mc-pipeline.config';

/** Endpoint do GPT Image 2.5 Flare (edição com referências) no fal. */
export const FAL_FLARE_EDIT_MODEL = 'openai/gpt-image-2.5/flare/edit';

/** `image_size` do endpoint (enum do OpenAPI lido em 31/10/2026) por razão pedida pelo chamador. */
const IMAGE_SIZE_BY_ASPECT: Readonly<Record<string, string>> = {
  '1:1': 'square_hd',
  '3:4': 'portrait_4_3',
  '4:3': 'landscape_4_3',
  '9:16': 'portrait_16_9',
  '16:9': 'landscape_16_9',
};

const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 300_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Imagem do personagem pelo GPT Image 2.5 Flare via fila do fal: `{ prompt, image_urls,
 * image_size, quality: 'high', num_images: 1, output_format: 'png' }`, resposta
 * `images[0].url`. Referências vão como data URI (o fal aceita; sem upload nem custo extra).
 * Sem saldo → `quota` (regra única de `provider-errors`), sem nova tentativa paga. Timeout
 * do poll é terminal (`provider_timeout`): a imagem pode ter sido cobrada e re-enviar pagaria
 * de novo (mesma política do Gemini com `retryOnTimeout:false`).
 */
@Injectable()
export class FalFlareCharacterImage implements CharacterImageProvider {
  private readonly logger = new Logger(FalFlareCharacterImage.name);

  constructor(
    private readonly fal: FalQueueClient,
    private readonly config: ConfigService,
  ) {}

  async generateImageWithModel(params: GeminiGenerateImageParams): Promise<CharacterImageResult> {
    if (!this.config.get<string>('FAL_API_KEY')) {
      throw new TerminalProviderError('FAL_API_KEY não configurada', PROVIDER_AUTH_CODE);
    }
    const input = await this.buildInput(params);
    const submitted = await this.fal.submit(FAL_FLARE_EDIT_MODEL, input);
    // A partir daqui a imagem JÁ está paga: falha transitória não pode repetir a geração (R10).
    try {
      return await this.collect(submitted);
    } catch (err) {
      throw this.afterSubmitFailure(err, submitted.requestId);
    }
  }

  private async collect(submitted: {
    requestId: string;
    statusUrl: string;
    responseUrl: string;
  }): Promise<CharacterImageResult> {
    await this.waitCompleted(submitted.statusUrl, submitted.responseUrl);
    const { body, billableUnits } = await this.fal.resultWithMeta<{
      images?: Array<{ url?: string }>;
    }>(submitted.responseUrl);
    const url = body.images?.[0]?.url;
    if (!url) {
      throw new TerminalProviderError(
        'Job COMPLETED mas a resposta não contém images[0].url',
        'invalid_provider_output',
      );
    }
    return {
      image: await this.download(url),
      model: FAL_FLARE_EDIT_MODEL,
      callUsage: falImageUsage(),
      billableUnits,
      requestId: submitted.requestId,
    };
  }

  /**
   * 5xx/rede no status, no resultado ou no download depois do submit viram `provider_response_lost`
   * (terminal): re-enviar pagaria outra imagem. O `requestId` fica na mensagem para conciliar no
   * painel do fal. Erros já terminais (saldo, chave, timeout, saída inválida) seguem como estão.
   */
  private afterSubmitFailure(err: unknown, requestId: string): unknown {
    if (err instanceof TerminalProviderError) return err;
    this.logger.warn(`Imagem paga ${requestId} não recolhida: ${(err as Error).message}`);
    return new TerminalProviderError(
      `A imagem foi gerada (pedido ${requestId}) mas não pôde ser recolhida: ${(err as Error).message}`,
      'provider_response_lost',
    );
  }

  private async buildInput(params: GeminiGenerateImageParams): Promise<Record<string, unknown>> {
    const refs = params.referenceImages ?? [];
    if (refs.length === 0) {
      throw new TerminalProviderError(
        'GPT Image 2.5 Flare (edit) exige ao menos 1 referência',
        'invalid_input',
      );
    }
    const { readFile } = await import('node:fs/promises');
    const urls: string[] = [];
    for (const ref of refs) {
      const buf = typeof ref === 'string' ? await readFile(ref) : ref;
      urls.push(`data:image/png;base64,${buf.toString('base64')}`);
    }
    return {
      prompt: params.prompt,
      image_urls: urls,
      image_size: IMAGE_SIZE_BY_ASPECT[params.aspectRatio ?? '1:1'] ?? 'auto',
      quality: 'high',
      num_images: 1,
      output_format: 'png',
    };
  }

  private async waitCompleted(statusUrl: string, responseUrl: string): Promise<void> {
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    for (;;) {
      const { status } = await this.fal.status(statusUrl);
      if (status === 'COMPLETED') return;
      if (Date.now() >= deadline) {
        await this.fal.cancel(responseUrl);
        throw new TerminalProviderError(
          'Imagem do personagem não concluiu no prazo (pode ter sido cobrada)',
          'provider_timeout',
        );
      }
      await sleep(POLL_INTERVAL_MS);
    }
  }

  private async download(url: string): Promise<Buffer> {
    if (!isAllowedFalVideoUrl(url)) {
      throw new TerminalProviderError(
        'URL de imagem fora da allowlist do fal',
        'invalid_provider_output',
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new TransientProviderError(`Download da imagem do fal falhou (${response.status})`);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (err) {
      if (err instanceof TransientProviderError) throw err;
      this.logger.warn(`Download da imagem do fal: ${(err as Error).message}`);
      throw new TransientProviderError(
        `Falha de rede no download da imagem: ${(err as Error).message}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
