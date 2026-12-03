import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';
import { bibleNotApproved, findOwnedKit } from './spot-lookup';

/**
 * O kit do personagem é do usuário e a versão da ficha fixada existe. `approved` e `superseded` servem; só `draft` é
 * 422 `BIBLE_NOT_APPROVED` (D-30). Kit de outro usuário vale como inexistente (`BIBLE_NOT_FOUND`, como no spot de hoje).
 */
@Injectable()
export class SpotComposeKitRefCheck implements SpotComposeReferenceCheck {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async check(ctx: {
    userId: string;
    document: SpotComposeDescriptor;
  }): Promise<SpotComposeMissingRef[]> {
    const [character] = composeBlocksOf(ctx.document, 'character');
    if (!character) return [];
    const kit = await findOwnedKit(this.dataSource, ctx.userId, character.kitId);
    const bible = kit
      ? await this.dataSource
          .getRepository(McCharacterBibleVersion)
          .findOneBy({ kitId: kit.id, version: character.bibleVersion })
      : null;
    if (bible?.status === 'draft') throw bibleNotApproved(character.kitId);
    if (bible) return [];
    return [
      {
        kind: 'kit',
        id: character.kitId,
        blockId: character.id,
        elementId: null,
        notFound: { code: 'BIBLE_NOT_FOUND', message: 'Personagem não encontrado.' },
      },
    ];
  }
}
