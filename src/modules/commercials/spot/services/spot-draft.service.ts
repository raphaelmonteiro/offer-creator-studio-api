import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { ProductsService } from '../../../products/products.service';
import { CommercialsService } from '../../commercials.service';
import { assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { applyDraftPatch, SpotDraftPatch } from '../domain/spot-draft';
import { SpotBox, SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { collectCharacterIssues } from '../domain/spot-character-issues';
import { assertPatchKeepsComposedArt } from '../domain/spot-composed-art-locked';
import { requireSpotComposedConfig } from '../domain/spot-compose-config';
import {
  assertComposedPatchFixed,
  assertComposedRegionsFixed,
} from '../domain/spot-composed-operations';
import { withComposedEstimateOfTier } from '../domain/spot-composed-tier-estimate';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import {
  assertInitialWindowCoversCharacter,
  assertWindowCoversInitial,
} from '../domain/spot-region-guard';
import { validateRegion, SpotCharacterIssue, SpotRegionIssue } from '../domain/spot-region';
import { SPOT_EDITABLE_STATUSES } from '../domain/spot-state-machine';
import { UpdateSpotDraftDto, ValidateRegionDto } from '../dto/update-spot-draft.dto';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { currentVersionOf, findOwnedSpot, initialRegionOf } from './spot-lookup';
import { revisionConflict } from './spot-revision-conflict';
import { SpotStateService } from './spot-state.service';
import { SpotViewService } from './spot-view.service';

/** Colunas do spot que acompanham o documento. */
const spotColumns = (document: SpotDocument, dto: UpdateSpotDraftDto) => ({
  ...(dto.title ? { title: dto.title.trim() } : {}),
  tier: document.tier,
  mode: document.mode,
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
    if (spot.revision !== dto.expectedRevision) throw revisionConflict(spot.revision);
    let next: SpotDocument;
    try {
      const current = migrateSpotDocument(version.document);
      // antes de ler o catálogo: a oferta do spot composto é um card do descritor
      assertPatchKeepsComposedArt(current, { products: dto.offers, coverage: dto.coverage });
      assertComposedPatchFixed(current, dto);
      next = applyDraftPatch(current, await this.toPatch(dto), parseSpotConfig().offersMax);
      if (next.tier !== current.tier) {
        next = withComposedEstimateOfTier(next, requireSpotComposedConfig());
      }
    } catch (err) {
      throw spotErrorToHttp(err);
    }
    await this.save(spot, version, next, dto);
    return this.views.load(await findOwnedSpot(this.dataSource, userId, spotId));
  }

  /** Sem custo e sem gravar: o que o arraste do frontend chama a cada solta. */
  async validate(userId: string, spotId: string, dto: ValidateRegionDto) {
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    const document = migrateSpotDocument(version.document);
    try {
      assertComposedRegionsFixed(document);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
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
    const issues: Array<SpotRegionIssue | SpotCharacterIssue> = validateRegion(
      dto.region,
      regions,
      document.art,
    );
    const art = document.contextSource === 'art_as_is';
    if (issues.length === 0 && art) {
      issues.push(...(await this.characterIssues(version, document, dto.region)));
    }
    // sem caixa o D53 não pôde ser aplicado: avisa mesmo com outros problemas na janela
    const warnings = art && !document.coverage.characterBox ? ['CHARACTER_BOX_UNKNOWN'] : [];
    return { valid: issues.length === 0, issues, warnings };
  }

  /**
   * As duas regras do personagem viram `issue` (nunca 422), para a tela e o `set_region` não
   * discordarem: a caixa detectada (D53) e, no vídeo entregue, conter a região inicial (D52).
   */
  private async characterIssues(
    version: McSpotVersion,
    document: SpotDocument,
    region: SpotBox,
  ): Promise<SpotCharacterIssue[]> {
    const checks: Array<() => void> = [];
    if ((SPOT_EDITABLE_STATUSES as readonly string[]).includes(version.status)) {
      checks.push(() => assertInitialWindowCoversCharacter(document, region));
    } else {
      const initial = await initialRegionOf(this.dataSource, version, document.region);
      checks.push(() => assertInitialWindowCoversCharacter(document, region, initial));
      checks.push(() => assertWindowCoversInitial(document, region, initial));
    }
    return collectCharacterIssues(checks, region);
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

  /**
   * A detecção grava `coverage.characterBox` sem subir a revisão; um PATCH que leu antes e grava
   * depois apagaria a caixa. Relê (com trava da linha) e mantém a mais nova (R79).
   */
  private async withLatestCharacterBox(
    manager: EntityManager,
    versionId: string,
    document: SpotDocument,
  ): Promise<Record<string, unknown>> {
    const rows: Array<{ present: boolean; box: SpotBox | null }> = await manager.query(
      `SELECT jsonb_exists(document -> 'coverage', 'characterBox') AS present,
              document #> '{coverage,characterBox}' AS box
         FROM mc_spot_versions WHERE id = $1 FOR UPDATE`,
      [versionId],
    );
    const raw = document as unknown as Record<string, unknown>;
    if (!rows[0]?.present) return raw;
    return { ...raw, coverage: { ...document.coverage, characterBox: rows[0].box } };
  }

  /** Grava documento (+ título/tier/modo do spot) e sobe a revisão; `compiled` volta a `draft`. */
  private async save(
    spot: McSpot,
    version: McSpotVersion,
    document: SpotDocument,
    dto: UpdateSpotDraftDto,
  ): Promise<void> {
    const spotPatch = spotColumns(document, dto);
    await this.dataSource.transaction(async (manager) => {
      const raw = (await this.withLatestCharacterBox(
        manager,
        version.id,
        document,
      )) as unknown as Record<string, unknown>;
      if (version.status === 'compiled') {
        const won = await this.state.move(manager, {
          spotId: spot.id,
          versionId: version.id,
          from: 'compiled',
          to: 'draft',
          expectedRevision: dto.expectedRevision,
          patch: { document: raw, compiled: null, compileHash: null },
        });
        if (!won) throw revisionConflict(spot.revision);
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
        if ((result.affected ?? 0) !== 1) throw revisionConflict(spot.revision);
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
