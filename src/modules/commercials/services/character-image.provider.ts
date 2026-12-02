import { Injectable } from '@nestjs/common';
import { GeminiGenerateImageParams } from '../../../shared/providers/gemini-image.provider';
import {
  CharacterImageProvider,
  CharacterImageResult,
  characterImageVendor,
} from '../domain/mc-character-image';
import { FalFlareCharacterImage } from './fal-flare-character-image';
import { GeminiCharacterImage } from './gemini-character-image';

export type { CharacterImageProvider, CharacterImageResult } from '../domain/mc-character-image';

/**
 * Roteador injetável usado pelos processors do kit: Gemini (comportamento atual, intacto) ou
 * GPT Image 2.5 Flare via fal, por `MC_KIT_IMAGE_PROVIDER` lida a cada chamada. O fornecedor
 * `mock` nunca chega aqui (os processors geram o PNG sintético antes); se chegar, é bug.
 */
@Injectable()
export class CharacterImageService implements CharacterImageProvider {
  constructor(
    private readonly gemini: GeminiCharacterImage,
    private readonly fal: FalFlareCharacterImage,
  ) {}

  async generateImageWithModel(params: GeminiGenerateImageParams): Promise<CharacterImageResult> {
    const vendor = characterImageVendor();
    if (vendor === 'fal') return this.fal.generateImageWithModel(params);
    if (vendor === 'gemini') return this.gemini.generateImageWithModel(params);
    throw new Error('CharacterImageService: o provedor mock não gera imagem pelo roteador');
  }
}
