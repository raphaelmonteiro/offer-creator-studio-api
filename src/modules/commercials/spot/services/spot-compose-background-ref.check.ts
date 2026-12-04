import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';

/** O 404 do fundo gerado que não existe (ao salvar e no `validate`); na leitura vira `SPOT_COMPOSE_BACKGROUND_GONE`. */
const BACKGROUND_NOT_FOUND = {
  code: 'SPOT_COMPOSE_BACKGROUND_NOT_FOUND',
  message: 'Fundo gerado não encontrado',
} as const;

/**
 * Os fundos gerados que o descritor guarda (change 58, ponto `SPOT_COMPOSE_REFERENCE_CHECKS` da 56): todo id de
 * `fill.imageId` (com `kind: 'ai'`) e de `ai.generatedIds` tem de ser geração `ready` do mesmo rascunho e do mesmo
 * usuário, e o arquivo do que está em uso tem de estar em `uploads`. O que falta volta como `background`, o fundo em
 * uso primeiro. Sem rascunho (`validate`, `POST` com `document`) nenhuma geração pode existir ainda: todo id gerado falta.
 */
@Injectable()
export class SpotComposeBackgroundRefCheck implements SpotComposeReferenceCheck {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly files: SpotBackgroundFilesService,
  ) {}

  async check(ctx: {
    userId: string;
    draftId: string | null;
    document: SpotComposeDescriptor;
  }): Promise<SpotComposeMissingRef[]> {
    const [background] = composeBlocksOf(ctx.document, 'background');
    if (!background) return [];
    const inUse = background.fill.kind === 'ai' ? background.fill.imageId : null;
    const ids = [...new Set([...(inUse ? [inUse] : []), ...background.ai.generatedIds])];
    if (ids.length === 0) return [];
    const ready = await this.readyOf(ctx, ids);
    const gone = await Promise.all(
      ids.map(async (id) => !(await this.usable(ready.get(id), id === inUse))),
    );
    return ids
      .filter((_id, index) => gone[index])
      .map((id) => ({
        kind: 'background' as const,
        id,
        blockId: background.id,
        elementId: null,
        notFound: BACKGROUND_NOT_FOUND,
      }));
  }

  /** As gerações prontas do rascunho do usuário entre os ids, por id (vazio sem rascunho). */
  private async readyOf(
    ctx: { userId: string; draftId: string | null },
    ids: string[],
  ): Promise<Map<string, McSpotComposeBackground>> {
    if (!ctx.draftId) return new Map();
    const rows = await this.dataSource.getRepository(McSpotComposeBackground).find({
      where: { draftId: ctx.draftId, userId: ctx.userId, status: 'ready', id: In(ids) },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Pronta e, no fundo em uso, com o arquivo em `uploads`. */
  private async usable(row: McSpotComposeBackground | undefined, inUse: boolean): Promise<boolean> {
    if (!row) return false;
    return !inUse || (!!row.imageUrl && (await this.files.exists(row.imageUrl)));
  }
}
