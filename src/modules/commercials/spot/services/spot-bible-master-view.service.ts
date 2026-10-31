import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { findModelPrice, mcModelPrices } from '../../domain/mc-kit-costs';
import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { FAL_FLARE_EDIT_MODEL } from '../../services/fal-flare-character-image';
import { MC_CANDIDATES_EXPIRE_S } from '../../services/mc-kit-candidates.service';
import { McKitViewService } from '../../services/mc-kit-view.service';
import { BibleSheet } from '../domain/bible-sheet';
import { buildMasterViewPrompt, masterViewCount } from '../domain/bible-master-view-prompt';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { ceilCredits } from '../domain/spot-credits';
import { BibleRevisionDto, MasterViewDto } from '../dto/bible.dto';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotBibleService } from './spot-bible.service';
import { SpotBibleViewService } from './spot-bible-view.service';

/**
 * Vista mestre da Bíblia (design 6): rodada de 3 candidatos (mascote e logo, rodadas anteriores
 * preservadas), escolha idempotente e estimativa em créditos. A geração roda no worker
 * (`BibleMasterViewProcessor`); aqui só se abre a rodada e se publica o job.
 */
@Injectable()
export class SpotBibleMasterViewService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly bible: SpotBibleService,
    private readonly views: SpotBibleViewService,
    private readonly kitView: McKitViewService,
    private readonly queue: AnimationQueueService,
  ) {}

  /** 3 candidatos da vista mestre (mascote e logo), rodadas anteriores preservadas; só custo de imagem. */
  async startMasterView(userId: string, kitId: string, dto: MasterViewDto) {
    const kit = await this.bible.ownedKit(userId, kitId);
    const draft = await this.bible.draftOf(kit.id);
    if (!(await this.kitView.resolveIdentityAsset(kit))) {
      throw spotErrorToHttp(
        new SpotRuleError('KIT_NOT_READY', 'O personagem ainda não tem imagem de referência.', {
          kitStatus: kit.status,
        }),
      );
    }
    const current = await this.views.roundView(draft);
    if (current?.status === 'generating') {
      throw new ConflictException({
        code: 'BIBLE_ROUND_IN_PROGRESS',
        message: 'As imagens da vista mestre ainda estão sendo geradas.',
      });
    }
    const roundId = randomUUID();
    const count = masterViewCount();
    const sheet = draft.sheet as unknown as BibleSheet;
    await this.dataSource.transaction(async (manager) => {
      await manager.save(
        Array.from({ length: count }, (_, idx) =>
          manager.create(McKitCandidate, {
            kitId: kit.id,
            roundId,
            idx,
            kind: 'master_view',
            prompt: buildMasterViewPrompt({ sheet, idx, adjustments: dto.adjustments }),
            adjustments: dto.adjustments?.trim() || null,
            bibleVersionId: draft.id,
          }),
        ),
      );
      await manager.update(
        McCharacterBibleVersion,
        { id: draft.id },
        { masterViewRoundId: roundId },
      );
    });
    await this.queue.publish(
      QUEUES.MC_IMAGE,
      { kitId: kit.id, bibleMasterView: true, bibleVersionId: draft.id, roundId },
      {
        expireInSeconds: MC_CANDIDATES_EXPIRE_S,
        singletonKey: `bible-master:${draft.id}:${roundId}`,
      },
    );
    const fresh = await this.dataSource
      .getRepository(McCharacterBibleVersion)
      .findOneByOrFail({ id: draft.id });
    return this.views.versionView(fresh, { estimatedCredits: this.estimateCredits(count) });
  }

  private estimateCredits(count: number): number {
    const rate = findModelPrice(FAL_FLARE_EDIT_MODEL, mcModelPrices());
    return ceilCredits(count * (rate?.usdPerImage ?? 0));
  }

  async chooseMasterView(
    userId: string,
    kitId: string,
    candidateId: string,
    dto: BibleRevisionDto,
  ) {
    const kit = await this.bible.ownedKit(userId, kitId);
    const draft = await this.bible.draftOf(kit.id);
    const candidates = this.dataSource.getRepository(McKitCandidate);
    const candidate = await candidates.findOneBy({
      id: candidateId,
      kind: 'master_view',
      bibleVersionId: draft.id,
    });
    if (!candidate) {
      throw new NotFoundException({
        code: 'BIBLE_CANDIDATE_NOT_FOUND',
        message: 'Imagem não encontrada.',
      });
    }
    if (!candidate.assetId) {
      throw spotErrorToHttp(
        new SpotRuleError('BIBLE_CANDIDATE_NOT_READY', 'Essa imagem ainda não ficou pronta.'),
      );
    }
    if (candidate.chosen && draft.masterViewAssetId === candidate.assetId) {
      return this.views.versionView(draft);
    }
    if (dto.expectedRevision !== draft.revision) throw this.bible.conflict(draft.revision);
    const done = await this.dataSource.transaction(async (manager) => {
      const result = await manager.update(
        McCharacterBibleVersion,
        { id: draft.id, revision: draft.revision, status: 'draft' },
        {
          masterViewAssetId: candidate.assetId,
          masterViewRoundId: candidate.roundId,
          revision: draft.revision + 1,
        },
      );
      if (!result.affected) return false;
      await manager.update(
        McKitCandidate,
        { roundId: candidate.roundId, kind: 'master_view' },
        { chosen: false },
      );
      await manager.update(McKitCandidate, { id: candidate.id }, { chosen: true });
      return true;
    });
    const fresh = await this.dataSource
      .getRepository(McCharacterBibleVersion)
      .findOneByOrFail({ id: draft.id });
    if (!done) throw this.bible.conflict(fresh.revision);
    return this.views.versionView(fresh);
  }
}
