import { Injectable } from '@nestjs/common';
import {
  GeminiGenerateImageParams,
  GeminiImageProvider,
} from '../../../shared/providers/gemini-image.provider';
import type { CharacterImageProvider, CharacterImageResult } from '../domain/mc-character-image';

/** Envolve `GeminiImageProvider.generateImageWithModel` sem mudar o comportamento (cadeia de modelos, retry, erros). */
@Injectable()
export class GeminiCharacterImage implements CharacterImageProvider {
  constructor(private readonly gemini: GeminiImageProvider) {}

  async generateImageWithModel(params: GeminiGenerateImageParams): Promise<CharacterImageResult> {
    const out = await this.gemini.generateImageWithModel(params);
    return { image: out.image, model: out.model, usage: out.usage ?? null };
  }
}
