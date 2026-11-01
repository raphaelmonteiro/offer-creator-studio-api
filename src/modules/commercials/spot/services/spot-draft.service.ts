import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ProductsService } from '../../../products/products.service';
import { CommercialsService } from '../../commercials.service';
import { assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { applyDraftPatch, SpotDraftPatch } from '../domain/spot-draft';
import { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { assertInitialWindowCoversCharacter } from '../domain/spot-region-guard';
import { validateRegion, SpotRegionIssue } from '../domain/spot-region';
import { SPOT_EDITABLE_STATUSES } from '../domain/spot-state-machine';
import { UpdateSpotDraftDto, ValidateRegionDto } from '../dto/update-spot-draft.dto';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';
import { SpotStateService } from './spot-state.service';
import { SpotViewService } from './spot-view.service';

const conflict = (currentRevision: number) =>
  new ConflictException({
    code: 'REVISION_CONFLICT',
    message: 'O vídeo foi alterado em outra aba. Recarregue e tente de novo.',
    details: { currentRevision },
  });

/**
 * `PATCH spots/:id/draft` e `POST spots/:id/region/validate` (design 7.3, rotas 5 e 7). Edição
 * só em `draft`/`compiled` (compiled volta a draft, TTS reaproveitado por hash); a região e a
 * cobertura são validadas ANTES de gravar, sem chamada paga. Revisão velha: 409 sem efeito.
 */
@Injectable()
export class SpotDraftService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly products: ProductsService,
    private readonly state: SpotStateService,
    private readonly commercials: CommercialsService,
    private readonly views: SpotViewService,
  ) {}

  async update(userId: string, spotId: string, dto: UpdateSpotDraftDto) {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    if (!(SPOT_EDITABLE_STATUSES as readonly string[]).includes(version.status)) {
      throw new ConflictException({
        code: 'SPOT_INVALID_STATE',
        message: 'Este vídeo não pode mais ser editado nesta etapa.',
        details: { status: version.status, allowed: SPOT_EDITABLE_STATUSES },
      });
    }
    if (spot.revision !== dto.expectedRevision) throw conflict(spot.revision);
    let next: SpotDocument;
    try {
      next = applyDraftPatch(
        migrateSpotDocument(version.document),
        await this.toPatch(dto),
        parseSpotConfig().offersMax,
      );
    } catch (err) {
      throw spotErrorToHttp(err);
    }
    await this.save(spot, version, next, dto);
    return this.views.load(await findOwnedSpot(this.dataSource, userId, spotId));
  }

  /** Sem custo e sem gravar: o que o arraste do frontend chama a cada solta. */
  async validate(userId: string, spotId: string, dto: ValidateRegionDto) {
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const document = migrateSpotDocument((await currentVersionOf(this.dataSource, spot)).document);
    // em `full_frame` a região é o quadro inteiro: não há área livre a validar (O1)
    if (document.mode === 'full_frame') return { valid: true, issues: [], warnings: [] };
    const regions = dto.coverage
      ? dto.coverage.map((c, i) => ({
          id: `tmp-${i}`,
          kind: c.kind,
          box: c.box,
          offerBeatId: null,
          layer: { source: 'art_pixels' as const },
        }))
      : document.coverage.regions;
    const issues: SpotRegionIssue[] = validateRegion(dto.region, regions, document.art);
    const warnings: string[] = [];
    if (issues.length === 0 && document.contextSource === 'art_as_is') {
      // a janela inicial tem de cobrir o personagem da arte (B8, D53): vira `issue`, não 422
      try {
        assertInitialWindowCoversCharacter(document, dto.region);
      } catch (err) {
        if (!(err instanceof SpotRuleError)) throw spotErrorToHttp(err);
        issues.push({
          code: 'CHARACTER_UNCOVERED',
          reason: 'CHARACTER_UNCOVERED',
          message: err.message,
          ...(err.details as object),
        } as never);
      }
      if (!document.coverage.characterBox) warnings.push('CHARACTER_BOX_UNKNOWN');
    }
    return { valid: issues.length === 0, issues, warnings };
  }

  private async toPatch(dto: UpdateSpotDraftDto): Promise<SpotDraftPatch> {
    const products = dto.offers
      ? await this.resolveProducts(dto.offers.map((o) => o.productId))
      : undefined;
    return {
      tier: dto.tier,
      mode: dto.mode,
      contextSource: dto.contextSource,
      region: dto.region,
      products,
      opening: dto.opening,
      closing: dto.closing,
      preset: dto.preset,
      coverage: dto.coverage?.regions,
      finish: dto.finish,
    };
  }

  private async resolveProducts(ids: string[]) {
    const found = [];
    for (const productId of ids) {
      try {
        found.push(await this.products.findOne(productId));
      } catch {
        throw spotErrorToHttp(
          new SpotRuleError(
            'SPOT_OFFER_PRODUCT_NOT_FOUND',
            'Um dos produtos escolhidos não existe mais no catálogo.',
            { productId },
          ),
        );
      }
    }
    return found;
  }

  /** Grava documento (+ título/tier/modo do spot) e sobe a revisão; `compiled` volta a `draft`. */
  private async save(
    spot: McSpot,
    version: McSpotVersion,
    document: SpotDocument,
    dto: UpdateSpotDraftDto,
  ): Promise<void> {
    const spotPatch = {
      ...(dto.title ? { title: dto.title.trim() } : {}),
      tier: document.tier,
      mode: document.mode,
    };
    await this.dataSource.transaction(async (manager) => {
      const raw = document as unknown as Record<string, unknown>;
      if (version.status === 'compiled') {
        const won = await this.state.move(manager, {
          spotId: spot.id,
          versionId: version.id,
          from: 'compiled',
          to: 'draft',
          expectedRevision: dto.expectedRevision,
          patch: { document: raw, compiled: null, compileHash: null },
        });
        if (!won) throw conflict(spot.revision);
        await manager.update(McSpot, { id: spot.id }, spotPatch);
      } else {
        const result = await manager
          .createQueryBuilder()
          .update(McSpot)
          .set({ ...spotPatch, revision: () => '"revision" + 1' })
          .where('id = :id AND revision = :rev AND status = :status', {
            id: spot.id,
            rev: dto.expectedRevision,
            status: 'draft',
          })
          .execute();
        if ((result.affected ?? 0) !== 1) throw conflict(spot.revision);
        await manager.update(McSpotVersion, { id: version.id }, { document: raw });
      }
      await this.commercials.appendEvent(manager, {
        userId: spot.userId,
        refKind: 'spot',
        refId: spot.id,
        kind: 'draft_updated',
        detail: { version: version.version },
      });
    });
  }
}
