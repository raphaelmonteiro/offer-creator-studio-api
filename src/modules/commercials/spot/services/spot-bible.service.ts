import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { MC_EVENTS_CHANNEL } from '../../../../shared/events/animation-events.service';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { sanitizeVoiceDeliveryOverride } from '../../domain/mc-voice-delivery';
import { McKitStatus } from '../../domain/mc-state-machines';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McKitCandidatesService } from '../../services/mc-kit-candidates.service';
import { McKitsService } from '../../services/mc-kits.service';
import { McVoicesService } from '../../services/mc-voices.service';
import { CommercialsService } from '../../commercials.service';
import {
  BibleSheet,
  initialBibleSheet,
  mergeBibleSheet,
  missingForApproval,
  validateLexicon,
} from '../domain/bible-sheet';
import { isUniqueViolation, SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { BibleRevisionDto, PatchBibleDto } from '../dto/bible.dto';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotBibleWardrobeService } from './spot-bible-wardrobe.service';
import { SpotBibleViewService } from './spot-bible-view.service';
import { BIBLE_NOT_FOUND_ERROR } from './spot-lookup';

const READY_KIT_STATUSES: McKitStatus[] = [
  McKitStatus.REVIEW,
  McKitStatus.CANDIDATES,
  McKitStatus.APPROVED,
];
const SUBJECT_TRANSLATION_INSTRUCTION =
  'Translate this short description of a character from Brazilian Portuguese to English. It is ' +
  'used as the subject of a sentence in image and video prompts. Reply with the translation only, ' +
  'as a noun phrase, literal, no final period, no quotes.';
const WARDROBE_TRANSLATION_INSTRUCTION =
  'Translate this clothing piece of a character from Brazilian Portuguese to English. It is used ' +
  'in image prompts. Reply with the translation only, literal, no quotes.';
const notFound = () => new NotFoundException({ ...BIBLE_NOT_FOUND_ERROR });

/**
 * Bíblia do Personagem v0 (task 1.19; design 6): versões por kit (`personagem@versão`), ficha com
 * figurino travado, voz do catálogo, léxico, vista mestre em N candidatos e aprovação única. Edição
 * depois de aprovada cria a versão N+1 em rascunho (spots existentes seguem na versão que usam).
 * Toda edição é CAS por `expectedRevision` (409 `REVISION_CONFLICT`). Kit de outro usuário = 404.
 */
@Injectable()
export class SpotBibleService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly views: SpotBibleViewService,
    private readonly kits: McKitsService,
    private readonly voices: McVoicesService,
    private readonly commercials: CommercialsService,
    private readonly transitions: TaskTransitionService,
    private readonly candidates: McKitCandidatesService,
    private readonly wardrobes: SpotBibleWardrobeService,
  ) {}

  async ownedKit(userId: string, kitId: string): Promise<McCharacterKit> {
    const kit = await this.dataSource.getRepository(McCharacterKit).findOneBy({ id: kitId });
    if (!kit || kit.userId !== userId) throw notFound();
    return kit;
  }

  private versionsOf(kitId: string): Promise<McCharacterBibleVersion[]> {
    return this.dataSource
      .getRepository(McCharacterBibleVersion)
      .find({ where: { kitId }, order: { version: 'DESC' } });
  }

  conflict(currentRevision: number): ConflictException {
    return new ConflictException({
      code: 'REVISION_CONFLICT',
      message: 'A Bíblia foi alterada em outra aba. Recarregue e tente de novo.',
      details: { currentRevision },
    });
  }

  async get(userId: string, kitId: string) {
    const kit = await this.ownedKit(userId, kitId);
    return this.views.bibleView(kit, await this.versionsOf(kit.id));
  }

  async getVersion(userId: string, kitId: string, version: number) {
    const kit = await this.ownedKit(userId, kitId);
    const row = await this.dataSource
      .getRepository(McCharacterBibleVersion)
      .findOneBy({ kitId: kit.id, version });
    if (!row) throw notFound();
    return this.views.versionView(row);
  }

  /** Idempotente: devolve o rascunho (ou a versão aprovada) existente; a v1 nasce pré-preenchida do kit. */
  async create(userId: string, kitId: string): Promise<{ created: boolean; view: unknown }> {
    const kit = await this.ownedKit(userId, kitId);
    const existing = await this.versionsOf(kit.id);
    if (existing.length > 0) {
      const current = existing.find((v) => v.status === 'draft') ?? existing[0];
      return { created: false, view: await this.views.versionView(current) };
    }
    if (!READY_KIT_STATUSES.includes(kit.status)) {
      throw spotErrorToHttp(
        new SpotRuleError('KIT_NOT_READY', 'O personagem ainda está sendo preparado.', {
          kitStatus: kit.status,
        }),
      );
    }
    const repo = this.dataSource.getRepository(McCharacterBibleVersion);
    const sheet = initialBibleSheet(kit.canonicalDesc);
    sheet.wardrobe = await this.wardrobes.suggest(kit);
    try {
      const saved = await repo.save(
        repo.create({
          userId,
          kitId: kit.id,
          version: 1,
          status: 'draft',
          sheet: sheet as unknown as Record<string, unknown>,
          voiceId: kit.voiceId,
          voiceDelivery: kit.voiceDelivery as Record<string, unknown> | null,
          lexicon: [],
        }),
      );
      return { created: true, view: await this.views.versionView(saved) };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // duas criações simultâneas: a perdedora devolve a versão que a outra gravou (200 idempotente)
      const [current] = await this.versionsOf(kit.id);
      return { created: false, view: await this.views.versionView(current) };
    }
  }

  async patch(userId: string, kitId: string, dto: PatchBibleDto) {
    const kit = await this.ownedKit(userId, kitId);
    const [latest] = await this.versionsOf(kit.id);
    if (!latest) throw notFound();
    if (dto.expectedRevision !== latest.revision) throw this.conflict(latest.revision);
    const changes = await this.resolveChanges(userId, latest, dto);
    const repo = this.dataSource.getRepository(McCharacterBibleVersion);
    if (latest.status === 'approved') {
      const forked = await this.forkDraft(repo, latest, changes);
      await this.notifyBible(userId, forked, 'draft');
      return { ...(await this.views.versionView(forked)), forked: true };
    }
    const result = await repo.update(
      { id: latest.id, revision: latest.revision, status: 'draft' },
      { ...changes, revision: latest.revision + 1 },
    );
    if (!result.affected) {
      const fresh = await repo.findOneBy({ id: latest.id });
      throw this.conflict(fresh?.revision ?? latest.revision);
    }
    const fresh = await repo.findOneByOrFail({ id: latest.id });
    return { ...(await this.views.versionView(fresh)), forked: false };
  }

  /** Versão N+1 em rascunho; outro fork simultâneo bate na UNIQUE e vira 409 `REVISION_CONFLICT`. */
  private async forkDraft(
    repo: Repository<McCharacterBibleVersion>,
    latest: McCharacterBibleVersion,
    changes: Partial<McCharacterBibleVersion>,
  ): Promise<McCharacterBibleVersion> {
    try {
      return await repo.save(
        repo.create({
          userId: latest.userId,
          kitId: latest.kitId,
          version: latest.version + 1,
          status: 'draft',
          masterViewAssetId: latest.masterViewAssetId,
          ...changes,
        }),
      );
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const [current] = await this.versionsOf(latest.kitId);
      throw this.conflict(current?.revision ?? latest.revision);
    }
  }

  /** Campos finais da versão depois do patch (valida voz e léxico antes de gravar qualquer coisa). */
  private async resolveChanges(userId: string, base: McCharacterBibleVersion, dto: PatchBibleDto) {
    try {
      const current = base.sheet as unknown as BibleSheet;
      const sheet = dto.sheet
        ? mergeBibleSheet(
            current,
            await this.inEnglish(userId, base.kitId, current, dto.sheet as Partial<BibleSheet>),
          )
        : current;
      return {
        sheet: sheet as unknown as Record<string, unknown>,
        voiceId: dto.voiceId
          ? await this.voices.resolveProviderVoiceId(userId, dto.voiceId)
          : base.voiceId,
        voiceDelivery:
          dto.voiceDelivery !== undefined
            ? (sanitizeVoiceDeliveryOverride(
                dto.voiceDelivery as Record<string, unknown>,
              ) as Record<string, unknown> | null)
            : base.voiceDelivery,
        lexicon: dto.lexicon ? validateLexicon(dto.lexicon) : base.lexicon,
      };
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }

  /** "Preencher com IA": grava o figurino lido da imagem (em versão aprovada, nasce a N+1). */
  async suggestWardrobe(userId: string, kitId: string, dto: BibleRevisionDto) {
    const kit = await this.ownedKit(userId, kitId);
    const [latest] = await this.versionsOf(kit.id);
    if (!latest) throw notFound();
    if (dto.expectedRevision !== latest.revision) throw this.conflict(latest.revision);
    const wardrobe = await this.wardrobes.suggest(kit);
    if (wardrobe.length === 0) {
      throw spotErrorToHttp(
        new SpotRuleError(
          'BIBLE_WARDROBE_NOT_SUGGESTED',
          'A IA não conseguiu listar o figurino. Preencha à mão.',
        ),
      );
    }
    return this.patch(userId, kitId, {
      expectedRevision: dto.expectedRevision,
      sheet: { wardrobe },
    });
  }

  private async inEnglish(
    userId: string,
    kitId: string,
    current: BibleSheet,
    patch: Partial<BibleSheet>,
  ): Promise<Partial<BibleSheet>> {
    const withSubject = await this.withEnglishSubject(userId, kitId, current, patch);
    if (!withSubject.wardrobe) return withSubject;
    const wardrobe = await Promise.all(
      withSubject.wardrobe.map(async (item) => {
        // a tela manda a peça escrita à mão com o mesmo texto nos dois idiomas
        const isNew = !current.wardrobe.some((old) => old.en === item.en && old.pt === item.pt);
        if (!isNew || !item.pt || item.en !== item.pt) return item;
        const en = await this.candidates.translateAdjustments(
          item.pt,
          { id: kitId, userId },
          WARDROBE_TRANSLATION_INSTRUCTION,
        );
        return { en, pt: item.pt };
      }),
    );
    return { ...withSubject, wardrobe };
  }

  /** Resumo escrito em português: `subject` (o que vai para o motor) é a tradução dele. */
  private async withEnglishSubject(
    userId: string,
    kitId: string,
    current: BibleSheet,
    patch: Partial<BibleSheet>,
  ): Promise<Partial<BibleSheet>> {
    const subjectPt = patch.subjectPt?.trim();
    if (subjectPt === undefined) return patch;
    if (subjectPt === current.subjectPt) return { ...patch, subjectPt, subject: current.subject };
    const translated = subjectPt
      ? await this.candidates.translateAdjustments(
          subjectPt,
          { id: kitId, userId },
          SUBJECT_TRANSLATION_INSTRUCTION,
        )
      : '';
    return { ...patch, subjectPt, subject: translated.slice(0, 300) };
  }

  async draftOf(kitId: string): Promise<McCharacterBibleVersion> {
    const [latest] = await this.versionsOf(kitId);
    if (!latest || latest.status !== 'draft') {
      throw spotErrorToHttp(
        new SpotRuleError(
          'BIBLE_VERSION_NOT_DRAFT',
          'Edite a Bíblia antes: não há versão em rascunho.',
        ),
      );
    }
    return latest;
  }

  /** Aprovação única; repetir devolve a versão aprovada. Kit em `review`: aprova o kit pelo caminho existente. */
  async approve(userId: string, kitId: string, dto: BibleRevisionDto) {
    const kit = await this.ownedKit(userId, kitId);
    const [latest] = await this.versionsOf(kit.id);
    if (!latest) throw notFound();
    if (latest.status === 'approved') return this.views.versionView(latest);
    if (dto.expectedRevision !== latest.revision) throw this.conflict(latest.revision);
    const missing = missingForApproval({
      sheet: latest.sheet as unknown as BibleSheet,
      voiceId: latest.voiceId,
      masterViewAssetId: latest.masterViewAssetId,
    });
    if (missing.length > 0) {
      throw spotErrorToHttp(
        new SpotRuleError('BIBLE_SHEET_INCOMPLETE', 'Faltam itens para aprovar o personagem.', {
          missing,
        }),
      );
    }
    if (kit.status === McKitStatus.REVIEW) {
      await this.kits.approveKit(userId, kit.id, {
        voiceId: latest.voiceId as string,
        delivery: (latest.voiceDelivery ?? undefined) as never,
      });
    }
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        McCharacterBibleVersion,
        { kitId: kit.id, status: 'approved' },
        { status: 'superseded' },
      );
      const approved = await manager.update(
        McCharacterBibleVersion,
        { id: latest.id, status: 'draft', revision: latest.revision },
        { status: 'approved', approvedAt: new Date(), revision: latest.revision + 1 },
      );
      if (!approved.affected) throw this.conflict(latest.revision + 1);
    });
    await this.notifyBible(userId, latest, 'approved');
    const fresh = await this.dataSource
      .getRepository(McCharacterBibleVersion)
      .findOneByOrFail({ id: latest.id });
    return this.views.versionView(fresh);
  }

  private async notifyBible(
    userId: string,
    row: Pick<McCharacterBibleVersion, 'id' | 'kitId' | 'version'>,
    status: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.commercials.appendEvent(manager, {
        userId,
        refKind: 'bible',
        refId: row.id,
        kind: 'transition',
        toStatus: status,
        detail: { version: row.version },
      });
      await this.transitions.notify(
        manager,
        userId,
        { kind: 'mc_bible', kitId: row.kitId, version: row.version, status },
        MC_EVENTS_CHANNEL,
      );
    });
  }
}
