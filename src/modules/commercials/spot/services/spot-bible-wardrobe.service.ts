import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import OpenAI from 'openai';
import { DataSource } from 'typeorm';
import { sniffImageMime } from '../../../../shared/providers/gemini-image.provider';
import { withOpenAiRetry } from '../../../../shared/providers/openai-errors';
import { getStrongModelConfig } from '../../../ai/config/openai-strong-models.config';
import { callProductChat } from '../../../ai/utils/ai-product-chat.util';
import { CommercialsService } from '../../commercials.service';
import { kitProviderCost, openAiUsage } from '../../domain/mc-kit-costs';
import { KitSheetItem } from '../../domain/kit-prompts';
import { KIT_CANONICAL_DESC_CALL } from '../../domain/mc-text-calls';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { recordKitProviderCost } from '../../services/mc-kit-costs';
import { McKitViewService } from '../../services/mc-kit-view.service';
import { McStorageService } from '../../services/mc-storage.service';

const FEATURE = 'commercials.bible-wardrobe';
const MAX_ITEMS = 8;
const MAX_TEXT = 120;
const SYSTEM_PROMPT =
  'List the clothing pieces and worn accessories of the character in the image, as a locked ' +
  'wardrobe for future videos. One item per piece, short, with its color and any visible detail. ' +
  'Only what is visible; if the character wears nothing, return an empty list. For each item give ' +
  'the English text ("en") and the Brazilian Portuguese text ("pt").';
const RESPONSE_FORMAT: OpenAI.ResponseFormatJSONSchema = {
  type: 'json_schema',
  json_schema: {
    name: 'bible_wardrobe',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['items'],
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['en', 'pt'],
            properties: { en: { type: 'string' }, pt: { type: 'string' } },
          },
        },
      },
    },
  },
};

/** Texto do modelo → peças válidas (as duas línguas preenchidas, no limite do campo). */
export function parseWardrobe(raw: string | null | undefined): KitSheetItem[] {
  const parsed = JSON.parse(raw || '{}') as { items?: Array<{ en?: string; pt?: string }> };
  return (parsed.items ?? [])
    .map((item) => ({
      en: (item.en ?? '').trim().slice(0, MAX_TEXT),
      pt: (item.pt ?? '').trim().slice(0, MAX_TEXT),
    }))
    .filter((item) => item.en && item.pt)
    .slice(0, MAX_ITEMS);
}

/**
 * Figurino lido pela IA da imagem do personagem. Best-effort: sem imagem, sem chave, em modo mock
 * ou com a chamada falhando devolve lista vazia, e o usuário preenche à mão.
 */
@Injectable()
export class SpotBibleWardrobeService {
  private readonly logger = new Logger(SpotBibleWardrobeService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly kitView: McKitViewService,
    private readonly storage: McStorageService,
    private readonly commercials: CommercialsService,
  ) {}

  async suggest(kit: McCharacterKit): Promise<KitSheetItem[]> {
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    if (!apiKey || (process.env.MC_KIT_PROVIDER ?? 'mock') === 'mock') return [];
    try {
      const asset = await this.kitView.resolveIdentityAsset(kit);
      const image = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
      if (!image) return [];
      const openai = new OpenAI({ apiKey });
      const model = getStrongModelConfig(this.config).kitVisionModel;
      const url = `data:${sniffImageMime(image)};base64,${image.toString('base64')}`;
      const response = await withOpenAiRetry(() =>
        callProductChat({
          openai,
          logger: this.logger,
          feature: FEATURE,
          spec: { model, ...KIT_CANONICAL_DESC_CALL },
          responseFormat: RESPONSE_FORMAT,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: [{ type: 'image_url', image_url: { url } }] },
          ],
        }),
      );
      await this.recordCost(kit, model, response);
      return parseWardrobe(response.choices[0]?.message?.content);
    } catch (err) {
      this.logger.warn(`Figurino não sugerido: ${String(err)}`);
      return [];
    }
  }

  private async recordCost(
    kit: McCharacterKit,
    model: string,
    response: OpenAI.Chat.ChatCompletion,
  ): Promise<void> {
    const cost = kitProviderCost({
      call: 'wardrobe_suggestion',
      provider: 'openai',
      model: response.model || model,
      usage: openAiUsage(response.usage),
    });
    await this.dataSource
      .transaction((manager) =>
        recordKitProviderCost(manager, this.commercials, kit, cost, { requestedModel: model }),
      )
      .catch((err: unknown) =>
        this.logger.warn(`Custo do figurino não registrado: ${String(err)}`),
      );
  }
}
