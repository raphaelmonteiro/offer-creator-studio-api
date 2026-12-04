import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  summarizeBackgrounds,
  type SpotBackgroundSummary,
} from '../domain/spot-background-summary';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { expireStaleBackgrounds } from './spot-background-expiry';
import { backgroundView, type SpotBackgroundView } from './spot-background-view';
import { SpotComposeDraftService } from './spot-compose-draft.service';

export type SpotBackgroundList = { items: SpotBackgroundView[] } & SpotBackgroundSummary;

/**
 * `GET …/drafts/:id/backgrounds` (change 58, D-15 e D-21): as tentativas do rascunho do dono em ordem de criação, com
 * o resumo. A geração `generating` há mais de 5 min vira `failed` com `JOB_EXPIRED` antes de ler. Rascunho de outro
 * usuário é 404; rascunho convertido em vídeo também lista (as imagens continuam existindo).
 */
@Injectable()
export class SpotBackgroundListService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly drafts: SpotComposeDraftService,
  ) {}

  async list(
    owner: { userId: string; draftId: string },
    config: SpotComposedConfig,
    now: Date = new Date(),
  ): Promise<SpotBackgroundList> {
    await this.drafts.findOwned(owner.userId, owner.draftId);
    await expireStaleBackgrounds(this.dataSource.manager, owner.draftId, now);
    const rows = await this.dataSource.getRepository(McSpotComposeBackground).find({
      where: { draftId: owner.draftId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return {
      items: rows.map(backgroundView),
      ...summarizeBackgrounds(rows, {
        max: config.aiBackgroundsMax,
        unitUsd: config.aiBackgroundUnitUsd,
      }),
    };
  }
}
