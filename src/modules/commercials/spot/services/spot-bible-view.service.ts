import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { VoiceCatalogEntry } from '../../../../shared/voice/voice-catalog.entity';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { MC_CANDIDATES_EXPIRE_S } from '../../services/mc-kit-candidates.service';
import { BibleSheet, sheetForView } from '../domain/bible-sheet';
import { bibleCandidateStatus, bibleRoundStatus } from '../domain/bible-round';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';

/** Preço e quantidade da vista mestre: a estimativa em créditos sai daqui (US$ nunca sai). */
export const MASTER_VIEW_EVENT_DONE = 'master_view_done';

/**
 * Respostas da Bíblia (design 6): `BibleVersionView` e `BibleView`. Voz sai como linha do catálogo
 * (`{id, name}`), vista mestre como URL; nenhum id de fornecedor, nenhum US$.
 */
@Injectable()
export class SpotBibleViewService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private async roundDone(versionId: string, roundId: string): Promise<boolean> {
    const rows = (await this.dataSource.query(
      `SELECT 1 FROM "mc_events" WHERE "refKind" = 'bible' AND "refId" = $1 AND "kind" = $2
         AND "detail"->>'roundId' = $3 LIMIT 1`,
      [versionId, MASTER_VIEW_EVENT_DONE, roundId],
    )) as unknown[];
    return rows.length > 0;
  }

  async roundView(version: McCharacterBibleVersion) {
    if (!version.masterViewRoundId) return null;
    const rows = await this.dataSource.getRepository(McKitCandidate).find({
      where: { roundId: version.masterViewRoundId, kind: 'master_view' },
      order: { idx: 'ASC' },
    });
    if (rows.length === 0) return null;
    const status = bibleRoundStatus({
      candidates: rows,
      done: await this.roundDone(version.id, version.masterViewRoundId),
      createdAt: rows[0].createdAt,
      now: new Date(),
      expireS: MC_CANDIDATES_EXPIRE_S,
    });
    const assets = await this.assets(rows.map((r) => r.assetId));
    return {
      roundId: version.masterViewRoundId,
      status,
      candidates: rows.map((row) => ({
        id: row.id,
        idx: row.idx,
        assetId: row.assetId,
        url: row.assetId ? (assets.get(row.assetId) ?? null) : null,
        chosen: row.chosen,
        status: bibleCandidateStatus(row, status),
      })),
    };
  }

  private async assets(ids: Array<string | null>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (unique.length === 0) return new Map();
    const found = await this.dataSource.getRepository(AnimationAsset).findBy({ id: In(unique) });
    return new Map(found.map((a) => [a.id, a.fileUrl ?? '']));
  }

  async versionView(version: McCharacterBibleVersion, extra: { estimatedCredits?: number } = {}) {
    const voice = version.voiceId
      ? await this.dataSource
          .getRepository(VoiceCatalogEntry)
          .findOneBy({ providerVoiceId: version.voiceId })
      : null;
    const master = await this.assets([version.masterViewAssetId]);
    return {
      id: version.id,
      kitId: version.kitId,
      version: version.version,
      status: version.status,
      revision: version.revision,
      sheet: sheetForView(version.sheet as unknown as BibleSheet),
      voice: voice ? { id: voice.id, name: voice.name } : null,
      voiceDelivery: version.voiceDelivery,
      lexicon: version.lexicon,
      masterView: version.masterViewAssetId
        ? { assetId: version.masterViewAssetId, url: master.get(version.masterViewAssetId) ?? '' }
        : null,
      masterViewRound: await this.roundView(version),
      approvedAt: version.approvedAt ? version.approvedAt.toISOString() : null,
      createdAt: version.createdAt.toISOString(),
      ...(extra.estimatedCredits != null ? { estimatedCredits: extra.estimatedCredits } : {}),
    };
  }

  async bibleView(kit: McCharacterKit, versions: McCharacterBibleVersion[]) {
    const working = versions.find((v) => v.status === 'draft') ?? null;
    const approved = versions.find((v) => v.status === 'approved') ?? null;
    return {
      kitId: kit.id,
      origin: kit.source === 'logo' ? 'logo' : 'mascot',
      style: kit.style,
      kitStatus: kit.status,
      working: working ? await this.versionView(working) : null,
      approved: approved ? await this.versionView(approved) : null,
      versions: versions.map((v) => ({
        version: v.version,
        status: v.status,
        approvedAt: v.approvedAt ? v.approvedAt.toISOString() : null,
      })),
    };
  }
}
