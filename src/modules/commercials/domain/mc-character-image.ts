import type {
  GeminiGenerateImageParams,
  GeminiUsage,
} from '../../../shared/providers/gemini-image.provider';
import type { McCallUsage } from './mc-kit-costs';

/** Fornecedor de imagem do personagem (`MC_KIT_IMAGE_PROVIDER`). */
export type CharacterImageVendor = 'mock' | 'gemini' | 'fal';

export interface CharacterImageResult {
  image: Buffer;
  /** Modelo que efetivamente gerou (chave da tarifa e do hash). */
  model: string;
  /** Gemini: tokens crus da chamada (o processor converte com `geminiUsage`). */
  usage?: GeminiUsage | null;
  /** fal: uso por imagem, sem tokens (a tarifa vem de `MC_KIT_PRICES`). */
  callUsage?: McCallUsage | null;
  /** fal: `x-fal-billable-units` da resposta. */
  billableUnits?: number | null;
  requestId?: string | null;
}

/**
 * Contrato das imagens do personagem do commercials (referências do kit, candidatos e vista mestre).
 * Mantém o nome e a forma de `GeminiImageProvider.generateImageWithModel`, para os processors não
 * mudarem de chamada: o fornecedor é escolhido por variável, não pelo chamador.
 */
export interface CharacterImageProvider {
  generateImageWithModel(params: GeminiGenerateImageParams): Promise<CharacterImageResult>;
}

/**
 * `MC_KIT_IMAGE_PROVIDER = mock | gemini | fal`; vazio segue `MC_KIT_PROVIDER` (mock → mock,
 * gemini → gemini; ausente → mock). Valor desconhecido é erro de configuração legível, nunca
 * outro fornecedor em silêncio.
 */
export function characterImageVendor(env: NodeJS.ProcessEnv = process.env): CharacterImageVendor {
  const raw = (
    env.MC_KIT_IMAGE_PROVIDER?.trim() ||
    env.MC_KIT_PROVIDER?.trim() ||
    'mock'
  ).toLowerCase();
  if (raw === 'mock' || raw === 'gemini' || raw === 'fal') return raw;
  throw new Error(`MC_KIT_IMAGE_PROVIDER: valor inválido "${raw}" (aceitos: mock, gemini, fal)`);
}

/** Uso cobrável de uma imagem do fal: 1 imagem, sem tokens. */
export function falImageUsage(): McCallUsage {
  return { inputTokens: 0, outputTokens: 0, images: 1 };
}

/** Linha de uso para o custo: o do fal já vem por imagem; o do Gemini converte tokens (`toGeminiUsage`). */
export function resolveImageUsage(
  generated: Pick<CharacterImageResult, 'usage' | 'callUsage'>,
  toGeminiUsage: (usage: GeminiUsage | null | undefined, images: number) => McCallUsage | null,
): McCallUsage | null {
  return generated.callUsage ?? toGeminiUsage(generated.usage, 1);
}
