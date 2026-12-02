import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { CommercialsService } from '../../commercials.service';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { CreateSpotDto, ListSpotsQueryDto } from '../dto/create-spot.dto';
import { assertOfferCount, buildSpotDocument } from '../domain/spot-document.builder';
import { SPOT_DOCUMENT_SCHEMA_VERSION, SpotDocument } from '../domain/spot-document';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { assertTierAndMode } from '../domain/spot-planner';
import { SPOT_STATUSES } from '../domain/spot-state-machine';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { McSpot, SpotMode, SpotTier } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { findOwnedSpot } from './spot-lookup';
import { spotDocumentInput } from './spot-create-input';
import { SpotCreateSourceService } from './spot-create-source.service';
import { SpotViewService } from './spot-view.service';

const notFound = (code: string, message: string) => new NotFoundException({ code, message });

/**
 * Documento do spot e rotas de criação/leitura (task 1.6; design 7.3 rotas 1 a 4). Criar NUNCA
 * chama fornecedor: monta o documento v1 (beats pelo catálogo, cobertura, região), grava spot
 * + versão 1 em `draft` na mesma transação e devolve a `SpotView`. Recurso de outro usuário
 * responde igual a inexistente (404).
 */
@Injectable()
export class SpotService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly commercials: CommercialsService,
    private readonly source: SpotCreateSourceService,
    private readonly views: SpotViewService,
  ) {}

  async create(userId: string, dto: CreateSpotDto) {
    try {
      return await this.createUnsafe(userId, dto);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }

  private async createUnsafe(userId: string, dto: CreateSpotDto) {
    assertSpotFormatEnabled();
    // preflight do render ANTES de gastar (design 10.8): falta comprovada = 422 RENDER_UNAVAILABLE
    await this.commercials.assertRenderAvailable('spot');
    if (dto.offers) assertOfferCount(dto.offers.length, parseSpotConfig().offersMax);
    const kit = await this.dataSource.getRepository(McCharacterKit).findOneBy({ id: dto.kitId });
    if (!kit || kit.userId !== userId)
      throw notFound('BIBLE_NOT_FOUND', 'Personagem não encontrado.');
    const bible = await this.approvedBible(kit.id, dto.bibleVersion);
    const origin = kit.source === 'logo' ? 'logo' : 'mascot';
    const tier = dto.tier ?? 'economico';
    const mode = dto.mode ?? 'over_art';
    assertTierAndMode({ tier, origin, mode });

    const source = await this.source.resolve(userId, dto);
    assertOfferCount(source.offerBeats.length, parseSpotConfig().offersMax);
    const document = buildSpotDocument(
      spotDocumentInput({ dto, kit, bible, source, tier, mode: source.mode, origin }),
    );
    const { spot, version } = await this.persistNewSpot({
      userId,
      dto,
      kit,
      bible,
      tier,
      mode,
      document,
    });
    return this.views.spotView(spot, [version], null);
  }

  /** Spot + versão 1 + evento na MESMA transação (nada fica pela metade). */
  private persistNewSpot(args: {
    userId: string;
    dto: CreateSpotDto;
    kit: McCharacterKit;
    bible: McCharacterBibleVersion;
    tier: SpotTier;
    mode: SpotMode;
    document: SpotDocument;
  }): Promise<{ spot: McSpot; version: McSpotVersion }> {
    const { userId, dto, kit, bible } = args;
    return this.dataSource.transaction(async (manager) => {
      const savedSpot = await manager.save(
        manager.create(McSpot, {
          userId,
          title: dto.title.trim(),
          kitId: kit.id,
          bibleVersion: bible.version,
          bibleVersionId: bible.id,
          tier: args.tier,
          mode: args.mode,
          status: 'draft',
        }),
      );
      const savedVersion = await manager.save(
        manager.create(McSpotVersion, {
          spotId: savedSpot.id,
          version: 1,
          origin: 'create',
          status: 'draft',
          schemaVersion: SPOT_DOCUMENT_SCHEMA_VERSION,
          document: args.document as unknown as Record<string, unknown>,
        }),
      );
      savedSpot.currentVersionId = savedVersion.id;
      await manager.save(savedSpot);
      await this.commercials.appendEvent(manager, {
        userId,
        refKind: 'spot',
        refId: savedSpot.id,
        kind: 'transition',
        fromStatus: null,
        toStatus: 'draft',
        detail: { version: 1, bibleVersion: bible.version },
      });
      return { spot: savedSpot, version: savedVersion };
    });
  }

  private async approvedBible(kitId: string, version?: number): Promise<McCharacterBibleVersion> {
    const repo = this.dataSource.getRepository(McCharacterBibleVersion);
    const bible = version
      ? await repo.findOneBy({ kitId, version, status: 'approved' })
      : await repo.findOne({ where: { kitId, status: 'approved' }, order: { version: 'DESC' } });
    if (!bible) {
      throw new SpotRuleError(
        'BIBLE_NOT_APPROVED',
        'Aprove a Bíblia do personagem antes de criar um vídeo com ele.',
        { kitId },
      );
    }
    return bible;
  }

  async list(userId: string, query: ListSpotsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    if (query.status && !(SPOT_STATUSES as readonly string[]).includes(query.status)) {
      throw new HttpException(
        { code: 'VALIDATION_ERROR', message: 'Status desconhecido.' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const [spots, total] = await this.dataSource.getRepository(McSpot).findAndCount({
      where: { userId, ...(query.status ? { status: query.status } : {}) },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const versions = await this.dataSource
      .getRepository(McSpotVersion)
      .findBy({ id: In(spots.map((s) => s.currentVersionId).filter(Boolean) as string[]) });
    const byId = new Map(versions.map((v) => [v.id, v]));
    return {
      data: await this.views.summaries(spots, byId),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  private ownedSpot(userId: string, id: string): Promise<McSpot> {
    return findOwnedSpot(this.dataSource, userId, id);
  }

  async get(userId: string, id: string) {
    return this.views.load(await this.ownedSpot(userId, id));
  }

  async getVersion(userId: string, id: string, version: number) {
    const spot = await this.ownedSpot(userId, id);
    const row = await this.dataSource
      .getRepository(McSpotVersion)
      .findOneBy({ spotId: spot.id, version });
    if (!row) throw notFound('SPOT_VERSION_NOT_FOUND', 'Versão não encontrada.');
    return this.views.versionView(row);
  }
}
