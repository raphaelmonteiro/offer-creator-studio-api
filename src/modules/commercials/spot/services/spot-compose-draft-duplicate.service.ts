import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { withBackgroundIds } from '../domain/spot-compose-background-ids';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import type { SpotComposeDraftState } from './spot-compose-draft-state';
import { SpotComposeDraftService } from './spot-compose-draft.service';

const COPY_SUFFIX = ' (cópia)';
const TITLE_MAX = 120;

const copyTitle = (title: string): string =>
  `${title.slice(0, TITLE_MAX - COPY_SUFFIX.length)}${COPY_SUFFIX}`;

/**
 * `POST /drafts/:id/duplicate`: a cópia editável de uma peça, inclusive a que já virou vídeo (o original não muda). Parte
 * da peça que o vídeo mostra hoje (a do "O preço mudou" fica no spot, não no rascunho) e leva os fundos gerados prontos,
 * com id e arquivo próprios: um fundo só vale no rascunho dele, e apagar o original não pode tirá-lo da cópia. A cópia
 * do fundo não custa nada, então vai com custo zero e sem registro no ledger.
 */
@Injectable()
export class SpotComposeDraftDuplicateService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly drafts: SpotComposeDraftService,
    private readonly files: SpotBackgroundFilesService,
  ) {}

  async duplicate(
    userId: string,
    id: string,
    config: SpotComposedConfig,
  ): Promise<SpotComposeDraftState> {
    const source = await this.drafts.findOwned(userId, id);
    const draftId = randomUUID();
    const backgrounds = await this.usableBackgrounds(source);
    const ids = new Map(backgrounds.map((row) => [row.id, randomUUID() as string]));
    try {
      const rows: McSpotComposeBackground[] = [];
      for (const row of backgrounds) rows.push(await this.copyOf(row, draftId, ids));
      const document = withBackgroundIds(await this.documentOf(source), ids);
      const copy = this.draftOf(source, draftId, document);
      await this.dataSource.transaction(async (manager) => {
        await manager.insert(McSpotComposeDraft, copy);
        if (rows.length) await manager.insert(McSpotComposeBackground, rows);
      });
      return this.drafts.stateOf(copy, config);
    } catch (err) {
      await this.files.removeDraftFolder(draftId);
      throw err;
    }
  }

  /** Os fundos prontos do rascunho cujos arquivos ainda estão em `uploads`. */
  private async usableBackgrounds(source: McSpotComposeDraft): Promise<McSpotComposeBackground[]> {
    const rows = await this.dataSource
      .getRepository(McSpotComposeBackground)
      .find({ where: { draftId: source.id, userId: source.userId, status: 'ready' } });
    const kept = await Promise.all(
      rows.map(
        async (row) =>
          (await this.files.exists(row.imageUrl)) && (await this.files.exists(row.thumbUrl)),
      ),
    );
    return rows.filter((_row, index) => kept[index]);
  }

  private async copyOf(
    row: McSpotComposeBackground,
    draftId: string,
    ids: Map<string, string>,
  ): Promise<McSpotComposeBackground> {
    const id = ids.get(row.id);
    const urls = await this.files.save(draftId, id, {
      image: await this.files.read(row.imageUrl),
      thumb: await this.files.read(row.thumbUrl),
    });
    return {
      ...row,
      ...urls,
      id,
      draftId,
      requestKey: randomUUID(),
      parentId: ids.get(row.parentId) ?? null,
      estimatedUsd: 0,
      actualUsd: 0,
      paidCallStartedAt: null,
      ledgerCallId: null,
    };
  }

  /** A peça congelada na versão corrente do vídeo; sem vídeo (ou sem peça nele), a do rascunho. */
  private async documentOf(source: McSpotComposeDraft): Promise<SpotComposeDescriptor> {
    if (!source.spotId) return source.document;
    const spot = await this.dataSource
      .getRepository(McSpot)
      .findOneBy({ id: source.spotId, userId: source.userId });
    const version =
      spot?.currentVersionId &&
      (await this.dataSource.getRepository(McSpotVersion).findOneBy({ id: spot.currentVersionId }));
    if (!version) return source.document;
    return migrateSpotDocument(version.document).art.composed?.descriptor ?? source.document;
  }

  private draftOf(
    source: McSpotComposeDraft,
    id: string,
    document: SpotComposeDescriptor,
  ): McSpotComposeDraft {
    const now = new Date();
    return {
      id,
      userId: source.userId,
      title: copyTitle(source.title),
      tier: source.tier,
      preset: source.preset,
      format: document.format,
      document,
      revision: 1,
      lastMutationId: null,
      creationKey: randomUUID(),
      spotId: null,
      createdAt: now,
      updatedAt: now,
    };
  }
}
