import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  SpotCharacterCutoutFailedContext,
  SpotCharacterCutoutReadyContext,
} from '../domain/spot-character-rule-context';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import {
  isCutoutReady,
  SpotCharacterCutout,
  SpotCharacterCutoutService,
} from './spot-character-cutout.service';
import type { SpotComposeContextLoader } from './spot-compose-tokens';
import { findOwnedBible } from './spot-lookup';

/**
 * Carregador do personagem (D-31 da 56, change 61): o recorte do kit e da versão da ficha do bloco, do cache em disco
 * ou rodado na hora (sem custo). `character` é `null` sem bloco de personagem, com kit de outro usuário ou
 * inexistente, com ficha inexistente ou em rascunho: sem erro, porque o 404 e o 422 saem das referências da 56.
 * Recorte que falha não é erro: vem `cutout: { ok: false, reason }`.
 */
@Injectable()
export class SpotComposeCharacterContextLoader implements SpotComposeContextLoader {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cutouts: SpotCharacterCutoutService,
  ) {}

  async load(ctx: {
    userId: string;
    document: SpotComposeDescriptor;
  }): Promise<Pick<SpotComposeRuleContext, 'character'>> {
    const [block] = composeBlocksOf(ctx.document, 'character');
    if (!block) return { character: null };
    const bible = await findOwnedBible(
      this.dataSource,
      ctx.userId,
      block.kitId,
      block.bibleVersion,
    );
    if (!bible || bible.status === 'draft') return { character: null };
    const cutout = await this.cutouts.resolve(bible.masterViewAssetId);
    return {
      character: {
        kitId: block.kitId,
        bibleVersion: block.bibleVersion,
        cutout: await this.contextOf(cutout),
      },
    };
  }

  private async contextOf(
    cutout: SpotCharacterCutout,
  ): Promise<SpotCharacterCutoutReadyContext | SpotCharacterCutoutFailedContext> {
    if (!isCutoutReady(cutout)) return { ok: false, reason: cutout.reason };
    const mask = await this.cutouts.maskOf(cutout);
    const { width, height, neckRatio, face, bands } = cutout.figure;
    return {
      ok: true,
      width,
      height,
      neckRatio,
      face,
      bands,
      alpha: (x, y) =>
        x >= 0 && y >= 0 && x < mask.width && y < mask.height ? mask.data[y * mask.width + x] : 0,
    };
  }
}
