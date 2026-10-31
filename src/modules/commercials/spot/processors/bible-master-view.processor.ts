import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
} from '../../../../shared/providers/provider-errors';
import { GEMINI_IMAGE_MODEL } from '../../../../shared/providers/gemini-image.provider';
import { CommercialsService } from '../../commercials.service';
import {
  CharacterImageResult,
  characterImageVendor,
  resolveImageUsage,
} from '../../domain/mc-character-image';
import { geminiUsage, kitProviderCost, McKitProviderCost } from '../../domain/mc-kit-costs';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { mockCharacterImage } from '../../processors/mc-kit-mock-image';
import { CharacterImageService } from '../../services/character-image.provider';
import { FAL_FLARE_EDIT_MODEL } from '../../services/fal-flare-character-image';
import { trackKitImageCall } from '../../services/mc-kit-image-ledger';
import { costMetadata, recordKitProviderCost } from '../../services/mc-kit-costs';
import { McKitViewService } from '../../services/mc-kit-view.service';
import { McStorageService } from '../../services/mc-storage.service';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { MASTER_VIEW_EVENT_DONE } from '../services/spot-bible-view.service';
import { SpotLedgerService } from '../services/spot-ledger.service';

interface PersistInput {
  kit: McCharacterKit;
  bible: McCharacterBibleVersion;
  row: McKitCandidate;
  generated: CharacterImageResult;
  cost: McKitProviderCost | null;
}

const MOCK_COLORS = ['#4F86C6', '#6BAA75', '#C68C4F', '#A05FB5', '#D9534F', '#2A9D8F'];

/**
 * Consumer da vista mestre da Bíblia (fila mc.image, payload `bibleMasterView`): gera os candidatos
 * da rodada UM a UM (em série), cada imagem com custo no kit E linha `image` no ledger. Sem saldo ou
 * chave: a rodada para (as próximas imagens nunca são pedidas), o que já ficou pronto é mantido, e um
 * `admin_alert` por rodada avisa o desenvolvedor. Ao fim grava SEMPRE o evento `master_view_done`
 * (é ele que tira a rodada de `generating`). Job duplicado/atrasado é no-op: linha que já tem asset
 * não é gerada de novo.
 */
@Injectable()
export class BibleMasterViewProcessor {
  private readonly logger = new Logger(BibleMasterViewProcessor.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly commercials: CommercialsService,
    private readonly images: CharacterImageService,
    private readonly storage: McStorageService,
    private readonly view: McKitViewService,
    private readonly ledger: SpotLedgerService,
  ) {}

  async process(job: { kitId: string; bibleVersionId: string; roundId: string }): Promise<void> {
    const bible = await this.dataSource
      .getRepository(McCharacterBibleVersion)
      .findOneBy({ id: job.bibleVersionId });
    const kit = await this.dataSource.getRepository(McCharacterKit).findOneBy({ id: job.kitId });
    if (!bible || !kit || bible.masterViewRoundId !== job.roundId) return;
    const rows = await this.dataSource
      .getRepository(McKitCandidate)
      .find({ where: { roundId: job.roundId, kind: 'master_view' }, order: { idx: 'ASC' } });
    const cache: { source: Buffer | null } = { source: null };
    let stopped: string | null = null;
    for (const row of rows) {
      if (row.assetId || stopped) continue;
      stopped = await this.attempt({ kit, bible, row }, cache);
    }
    await this.finish(kit, bible, job.roundId, stopped);
  }

  /** Gera uma imagem; devolve o código que PARA a rodada (cota ou chave) e `null` nos demais casos. */
  private async attempt(
    target: { kit: McCharacterKit; bible: McCharacterBibleVersion; row: McKitCandidate },
    cache: { source: Buffer | null },
  ): Promise<string | null> {
    const { kit, bible, row } = target;
    try {
      cache.source ??= await this.loadSource(kit);
      await this.generate(kit, bible, row, cache.source);
      return null;
    } catch (err) {
      const code = err instanceof TerminalProviderError ? err.code : 'generation_failed';
      this.logger.warn(
        `Bíblia ${bible.id}: imagem ${row.idx} falhou (${code}): ${(err as Error).message}`,
      );
      return code === PROVIDER_QUOTA_CODE || code === PROVIDER_AUTH_CODE ? code : null;
    }
  }

  private async loadSource(kit: McCharacterKit): Promise<Buffer> {
    const asset = await this.view.resolveIdentityAsset(kit);
    const buffer = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
    if (!buffer) throw new Error('Imagem de referência do personagem não encontrada');
    return buffer;
  }

  private async generate(
    kit: McCharacterKit,
    bible: McCharacterBibleVersion,
    row: McKitCandidate,
    source: Buffer,
  ): Promise<void> {
    const vendor = characterImageVendor();
    let generated: CharacterImageResult;
    if (vendor === 'mock') {
      generated = {
        image: await mockCharacterImage({
          background: '#E5E7EB',
          color: MOCK_COLORS[row.idx % MOCK_COLORS.length],
          label: `vista mestre ${row.idx + 1} — mock`,
        }),
        model: 'mock',
      };
    } else {
      generated = await trackKitImageCall(
        this.ledger,
        {
          kit,
          bibleVersionId: bible.id,
          vendor: vendor === 'fal' ? 'fal' : 'gemini',
          model: vendor === 'fal' ? FAL_FLARE_EDIT_MODEL : GEMINI_IMAGE_MODEL,
          call: 'master_view',
        },
        () =>
          this.images.generateImageWithModel({
            prompt: row.prompt,
            referenceImages: [source],
            aspectRatio: '3:4',
            retryOnTimeout: false,
          }),
      );
    }
    const cost: McKitProviderCost | null =
      vendor === 'mock'
        ? null
        : kitProviderCost({
            call: 'master_view',
            provider: vendor === 'fal' ? 'fal' : 'gemini',
            model: generated.model,
            usage: resolveImageUsage(generated, geminiUsage),
          });
    await this.persist({ kit, bible, row, generated, cost });
  }

  /** Grava arquivo + asset + custo do kit + vínculo na linha (CAS `assetId IS NULL`; perdedor é descartado). */
  private async persist(input: PersistInput): Promise<void> {
    const url = await this.saveMasterViewFile(input);
    await this.dataSource.transaction((manager) => this.attachMasterViewAsset(manager, input, url));
  }

  /** Arquivo no bucket; se falhar, a imagem JÁ foi paga: o custo do kit fica registrado antes de propagar. */
  private async saveMasterViewFile(input: PersistInput): Promise<string> {
    const { kit, row, generated, cost } = input;
    try {
      return await this.storage.saveFile(
        `commercials/kits/${kit.id}`,
        `master-${row.roundId.slice(0, 8)}-${row.idx}-${Date.now()}.png`,
        generated.image,
      );
    } catch (err) {
      if (cost) {
        await this.dataSource.transaction((m) =>
          recordKitProviderCost(m, this.commercials, kit, cost, {
            ...this.costContext(input),
            assetId: null,
          }),
        );
      }
      throw err;
    }
  }

  /** Asset `kit_candidate`, custo do kit e vínculo da linha por CAS; quem perdeu a corrida descarta o asset. */
  private async attachMasterViewAsset(
    manager: EntityManager,
    input: PersistInput,
    url: string,
  ): Promise<void> {
    const { kit, row, generated, cost } = input;
    const context = this.costContext(input);
    const asset = await manager.save(AnimationAsset, {
      userId: kit.userId,
      kind: 'kit_candidate' as const,
      status: 'ready' as const,
      name: `Vista mestre ${row.idx + 1} — ${kit.id.slice(0, 8)}`,
      origin: 'ai_generated' as const,
      fileUrl: url,
      mimeType: 'image/png',
      fileSize: String(generated.image.length),
      contentHash: createHash('sha256').update(generated.image).digest('hex'),
      metadata: {
        ...context,
        kitId: kit.id,
        candidateKind: 'master_view',
        model: generated.model,
        ...costMetadata(cost),
      },
    });
    if (cost) {
      await recordKitProviderCost(manager, this.commercials, kit, cost, {
        ...context,
        assetId: asset.id,
      });
    }
    const won = await manager.update(
      McKitCandidate,
      { id: row.id, assetId: IsNull() },
      { assetId: asset.id },
    );
    if (!won.affected) await manager.softDelete(AnimationAsset, asset.id);
  }

  private costContext(input: PersistInput) {
    return {
      roundId: input.row.roundId,
      candidateId: input.row.id,
      idx: input.row.idx,
      bibleVersionId: input.bible.id,
    };
  }

  /** Evento terminal da rodada + um `admin_alert` por rodada quando faltou saldo ou chave. */
  private async finish(
    kit: McCharacterKit,
    bible: McCharacterBibleVersion,
    roundId: string,
    stopped: string | null,
  ): Promise<void> {
    const pending = await this.dataSource
      .getRepository(McKitCandidate)
      .count({ where: { roundId, kind: 'master_view', assetId: IsNull() } });
    const total = await this.dataSource
      .getRepository(McKitCandidate)
      .count({ where: { roundId, kind: 'master_view' } });
    await this.dataSource.transaction(async (manager) => {
      await this.commercials.appendEvent(manager, {
        userId: kit.userId,
        refKind: 'bible',
        refId: bible.id,
        kind: MASTER_VIEW_EVENT_DONE,
        detail: {
          roundId,
          ready: total - pending,
          requested: total,
          ...(stopped ? { stopped } : {}),
        },
      });
      if (stopped) {
        await this.commercials.appendEvent(manager, {
          userId: kit.userId,
          refKind: 'bible',
          refId: bible.id,
          kind: 'admin_alert',
          detail: { roundId, errorCode: stopped, provider: characterImageVendor() },
        });
      }
    });
    if (stopped) {
      this.logger.error(
        `ADMIN_ALERT ${stopped} bíblia=${bible.id} kit=${kit.id} rodada=${roundId}`,
      );
    }
  }
}
