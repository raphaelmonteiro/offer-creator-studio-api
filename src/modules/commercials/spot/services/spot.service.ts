import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource, In } from 'typeorm';
import { ProductsService } from '../../../products/products.service';
import { CommercialsService } from '../../commercials.service';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McArtService } from '../../services/mc-art.service';
import { McFromArtService } from '../../services/mc-from-art.service';
import { CreateSpotDto, ListSpotsQueryDto } from '../dto/create-spot.dto';
import { assertOfferCount, buildSpotDocument } from '../domain/spot-document.builder';
import { SPOT_DOCUMENT_SCHEMA_VERSION } from '../domain/spot-document';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { assertTierAndMode } from '../domain/spot-planner';
import { SPOT_STATUSES } from '../domain/spot-state-machine';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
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
    private readonly art: McArtService,
    private readonly fromArt: McFromArtService,
    private readonly products: ProductsService,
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
    assertOfferCount(dto.offers.length, parseSpotConfig().offersMax);
    const kit = await this.dataSource.getRepository(McCharacterKit).findOneBy({ id: dto.kitId });
    if (!kit || kit.userId !== userId)
      throw notFound('BIBLE_NOT_FOUND', 'Personagem não encontrado.');
    const bible = await this.approvedBible(kit.id, dto.bibleVersion);
    const origin = kit.source === 'logo' ? 'logo' : 'mascot';
    const tier = dto.tier ?? 'economico';
    const mode = dto.mode ?? 'over_art';
    assertTierAndMode({ tier, origin, mode });

    const art = await this.resolveArt(userId, dto);
    const products = await this.resolveProducts(dto.offers.map((o) => o.productId));
    const document = buildSpotDocument({
      art,
      character: {
        kitId: kit.id,
        bibleVersion: bible.version,
        bibleVersionId: bible.id,
        masterViewAssetId: bible.masterViewAssetId as string,
        voiceId: bible.voiceId as string,
        voiceDelivery: bible.voiceDelivery,
        lexicon: bible.lexicon,
        subject: String((bible.sheet as { subject?: string }).subject ?? ''),
        origin,
      },
      tier,
      mode,
      contextSource: dto.contextSource ?? 'art_as_is',
      products,
      opening: dto.opening,
      closing: dto.closing,
      preset: dto.preset ?? 'apresenta',
      region: dto.region,
      coverage: dto.coverage?.regions,
      finish: dto.finish,
    });
    const { spot, version } = await this.dataSource.transaction(async (manager) => {
      const savedSpot = await manager.save(
        manager.create(McSpot, {
          userId,
          title: dto.title.trim(),
          kitId: kit.id,
          bibleVersion: bible.version,
          bibleVersionId: bible.id,
          tier,
          mode,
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
          document: document as unknown as Record<string, unknown>,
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
    return this.views.spotView(spot, [version], null);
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

  private async resolveArt(userId: string, dto: CreateSpotDto) {
    const missing = () =>
      new SpotRuleError('SPOT_ART_NOT_FOUND', 'A arte escolhida não foi encontrada.');
    const asset = await this.art.findOwned(userId, dto.artAssetId).catch(() => {
      throw missing();
    });
    let source = null;
    if (dto.sourceArt) {
      const loaded = await this.fromArt
        .loadSource(dto.sourceArt.kind, dto.sourceArt.id)
        .catch(() => {
          throw missing();
        });
      source = {
        kind: dto.sourceArt.kind,
        id: loaded.id,
        pageIndex: dto.sourceArt.pageIndex ?? 0,
        snapshotHash: createHash('sha256').update(JSON.stringify(loaded.payload)).digest('hex'),
      };
    }
    return {
      assetId: asset.id,
      widthPx: asset.width as number,
      heightPx: asset.height as number,
      aspectRatio: (asset.metadata as { aspectRatio: never }).aspectRatio,
      hash: asset.contentHash as string,
      source,
    };
  }

  private async resolveProducts(ids: string[]) {
    const found = [];
    for (const productId of ids) {
      try {
        found.push(await this.products.findOne(productId));
      } catch {
        throw new SpotRuleError(
          'SPOT_OFFER_PRODUCT_NOT_FOUND',
          'Um dos produtos escolhidos não existe mais no catálogo.',
          { productId },
        );
      }
    }
    return found;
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

  private async ownedSpot(userId: string, id: string): Promise<McSpot> {
    const spot = await this.dataSource.getRepository(McSpot).findOneBy({ id, userId });
    if (!spot) throw notFound('SPOT_NOT_FOUND', 'Vídeo não encontrado.');
    return spot;
  }

  async get(userId: string, id: string) {
    const spot = await this.ownedSpot(userId, id);
    const versions = await this.dataSource
      .getRepository(McSpotVersion)
      .find({ where: { spotId: spot.id }, order: { version: 'ASC' } });
    return this.views.spotView(spot, versions, null);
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
