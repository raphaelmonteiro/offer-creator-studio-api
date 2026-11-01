import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { SpotDocument } from '../domain/spot-document';
import { SpotRuleError } from '../domain/spot-errors';
import { FramingResult, judgeFraming, regionFrameEdges } from '../domain/spot-framing';
import { boxToPixels } from '../domain/spot-model-facing';
import { parseOperationParams } from '../domain/spot-operation-params';
import { ClipWindowPx, scaleWindow } from '../domain/spot-operations';
import { SpotConfirmDto } from '../dto/spot-operation.dto';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { initialRegionOf } from './spot-lookup';
import { claimQuote } from './spot-quote-claim';
import { checkNewRegion } from './spot-quote-estimate';
import { enqueueAssembly, invalidState } from './spot-review.service';
import { SpotStateService } from './spot-state.service';
import { spawnNextVersion } from './spot-version-spawn';
import { AnimationQueueService } from '../../../../shared/queue/animation-queue.service';

export interface OperationContext {
  spot: McSpot;
  version: McSpotVersion;
  document: SpotDocument;
  quote: McSpotQuote;
  dto: SpotConfirmDto;
}

/**
 * `set_region` (design 11.3, D40): tamanho/posição do personagem. Só remonta: reaproveita a tomada
 * escolhida (copiada como rodada 0 da versão N+1, mesmo arquivo, `inherited`), 0 crédito, nenhuma
 * chamada paga. Região inválida, de outra proporção ou que corta o personagem é 422 e a versão
 * atual continua como está (nada é criado nem cobrado).
 */
@Injectable()
export class SpotOperationsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
  ) {}

  /** `false` = outra confirmação da mesma cotação venceu (o chamador devolve o replay). */
  async setRegion(ctx: OperationContext): Promise<boolean> {
    const params = parseOperationParams('set_region', ctx.quote.params);
    if (params.operation !== 'set_region') throw new Error('set_region: parâmetros inesperados');
    checkNewRegion(
      ctx.document,
      params,
      await initialRegionOf(this.dataSource, ctx.version, ctx.document.region),
    );
    const chosen = await this.chosenCandidate(ctx.version);
    const framing = reframe(chosen, ctx.document, params.region);
    if (!framing.ok) {
      throw new SpotRuleError('SPOT_CLIP_CROPPED', framing.message ?? '', {
        reason: framing.reason ?? 'CROPPED_EDGE',
      });
    }
    return this.dataSource.transaction((manager) =>
      this.apply(manager, { ...ctx, chosen, region: params.region, framing }),
    );
  }

  private async chosenCandidate(version: McSpotVersion): Promise<McSpotCandidate> {
    const chosen = version.chosenCandidateId
      ? await this.dataSource
          .getRepository(McSpotCandidate)
          .findOneBy({ id: version.chosenCandidateId })
      : null;
    if (!chosen?.assetId) throw invalidState(version.status, ['finalized com tomada escolhida']);
    return chosen;
  }

  private async apply(
    manager: EntityManager,
    ctx: OperationContext & {
      chosen: McSpotCandidate;
      region: SpotDocument['region'];
      framing: FramingResult;
    },
  ): Promise<boolean> {
    const versionId = randomUUID();
    if (!(await claimQuote(manager, ctx.quote.id, versionId))) return false;
    const document = { ...ctx.document, region: ctx.region };
    const next = await spawnNextVersion(manager, {
      spot: ctx.spot,
      base: ctx.version,
      origin: 'set_region',
      document,
      status: 'approved',
      expectedRevision: ctx.dto.expectedRevision,
      credits: 0,
      inherit: { compiled: ctx.version.compiled, compileHash: ctx.version.compileHash },
      versionId,
    });
    const copy = await manager.save(manager.create(McSpotCandidate, inheritedCandidate(ctx, next)));
    await manager.update(McSpotVersion, { id: next.id }, { chosenCandidateId: copy.id });
    const move = { spotId: ctx.spot.id, versionId: next.id };
    await this.state.move(manager, { ...move, from: 'approved', to: 'assembling' });
    await enqueueAssembly(this.queue, manager, move, `region:${ctx.spot.revision}`);
    return true;
  }
}

/** Enquadramento da tomada escolhida na região nova (caixa do movimento guardada no ingest). */
function reframe(
  chosen: McSpotCandidate,
  document: SpotDocument,
  region: SpotDocument['region'],
): FramingResult {
  const stored = (chosen.framing ?? {}) as { bbox?: FramingResult['bbox']; score?: number };
  return judgeFraming({
    bbox: stored.bbox ?? null,
    edgesOnFrame: regionFrameEdges(region, document.mode === 'full_frame'),
    score: stored.score ?? 0,
    lowScore: false,
  });
}

/** Linha da tomada herdada: mesmo arquivo, rodada 0, janela proporcional à região nova. */
function inheritedCandidate(
  ctx: OperationContext & {
    chosen: McSpotCandidate;
    region: SpotDocument['region'];
    framing: FramingResult;
  },
  next: McSpotVersion,
): Partial<McSpotCandidate> {
  const { chosen } = ctx;
  const before = boxToPixels(ctx.document.region, ctx.document.art);
  const after = boxToPixels(ctx.region, ctx.document.art);
  const measured = (chosen.measured ?? {}) as { window?: ClipWindowPx };
  const window = scaleWindow(
    measured.window,
    { w: before.width, h: before.height },
    { w: after.width, h: after.height },
  );
  return {
    spotId: ctx.spot.id,
    versionId: next.id,
    round: 0,
    idx: 0,
    engineKey: chosen.engineKey,
    engineModel: chosen.engineModel,
    engineVersion: chosen.engineVersion,
    resolution: chosen.resolution,
    aspectRatio: chosen.aspectRatio,
    seed: chosen.seed,
    variant: chosen.variant,
    promptText: chosen.promptText,
    status: 'ready',
    assetId: chosen.assetId,
    measured: {
      ...measured,
      ...(window ? { window } : {}),
      inherited: true,
      inheritedFrom: chosen.id,
    },
    framing: { ...ctx.framing },
    inspection: chosen.inspection,
    vetoes: [],
    chosen: true,
  };
}
