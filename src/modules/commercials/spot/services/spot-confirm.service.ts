import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { assertSpotFormatEnabled, mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import {
  assertGenerateAnotherCap,
  assertVersionCostCeiling,
  roundCost,
  SpotOperation,
} from '../domain/spot-quote';
import { assertRegionFree } from '../domain/spot-region-guard';
import { SpotStatus } from '../domain/spot-state-machine';
import { buildRoundCandidates } from '../domain/spot-round';
import { SpotConfirmDto } from '../dto/spot-operation.dto';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { SpotLedgerService } from './spot-ledger.service';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';
import { SpotCommandResult } from './spot-prepare.service';
import { assertBaseState } from './spot-quote.service';
import { SpotStateService } from './spot-state.service';
import { SpotViewService } from './spot-view.service';

/** Operações cujo `confirm` já roda uma rodada de clipes na MESMA versão (P-53, design 11.1). */
const ROUND_OPERATIONS = ['produce', 'generate_another'];

const revisionConflict = (currentRevision: number) =>
  new ConflictException({
    code: 'REVISION_CONFLICT',
    message: 'O vídeo foi alterado em outra aba. Recarregue e tente de novo.',
    details: { currentRevision },
  });

/**
 * `operations/confirm` (design 7.3 rota 11): consome a cotação UMA vez (CAS em `confirmedAt`;
 * repetir devolve o mesmo resultado com `replayed`), confere revisão (409 sem cobrança), refaz as
 * recusas de regra, cobra os créditos COTADOS, abre os N=2 candidatos e enfileira o worker, tudo
 * na mesma transação. Hoje confirma `produce` e `generate_another`; as operações que criam a
 * versão N+1 (`update_offer`, `edit_script`, `set_preset`, `set_region`) chegam nas tasks 1.15–1.18.
 */
@Injectable()
export class SpotConfirmService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
    private readonly views: SpotViewService,
    private readonly ledger: SpotLedgerService,
    private readonly providers: SpotClipProviderResolver,
  ) {}

  async confirm(userId: string, spotId: string, dto: SpotConfirmDto): Promise<SpotCommandResult> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const quote = await this.dataSource
      .getRepository(McSpotQuote)
      .findOneBy({ id: dto.quoteId, spotId: spot.id, userId });
    if (!quote) {
      throw new NotFoundException({
        code: 'SPOT_QUOTE_NOT_FOUND',
        message: 'Cotação não encontrada.',
      });
    }
    if (quote.confirmedAt) return this.replay(spot);
    this.assertFresh(spot, quote, dto);
    try {
      const won = await this.run(spot, quote, dto);
      return won ? this.result(spot, false) : this.replay(spot);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }

  /** Cotação vencida (409), revisão velha (409, nada cobrado) e `blocked` (422). */
  private assertFresh(spot: McSpot, quote: McSpotQuote, dto: SpotConfirmDto): void {
    if (quote.expiresAt.getTime() < Date.now()) {
      throw new ConflictException({
        code: 'SPOT_QUOTE_EXPIRED',
        message: 'A cotação venceu. Peça uma nova para ver o custo atual.',
      });
    }
    if (dto.expectedRevision !== spot.revision || quote.expectedRevision !== spot.revision) {
      throw revisionConflict(spot.revision);
    }
    if (quote.blocked) {
      throw spotErrorToHttp(
        new SpotRuleError(quote.blocked.code, quote.blocked.message, {
          credits: quote.credits,
          tier: spot.tier,
        }),
      );
    }
  }

  private async run(spot: McSpot, quote: McSpotQuote, dto: SpotConfirmDto): Promise<boolean> {
    if (!ROUND_OPERATIONS.includes(quote.operation)) {
      throw new SpotRuleError(
        'SPOT_OPERATION_NOT_AVAILABLE',
        'Esta alteração ainda não está disponível para confirmar.',
        { operation: quote.operation },
      );
    }
    const version = await currentVersionOf(this.dataSource, spot);
    if (version.id !== quote.baseVersionId) throw revisionConflict(spot.revision);
    const document = migrateSpotDocument(version.document);
    const round = await this.revalidate(spot, version, document, quote);
    return this.dataSource.transaction((manager) =>
      this.apply(manager, { spot, version, document, quote, dto, round }),
    );
  }

  /** Mesmas recusas da cotação, refeitas antes de gastar (a arte e a versão podem ter mudado). */
  private async revalidate(
    spot: McSpot,
    version: McSpotVersion,
    document: SpotDocument,
    quote: McSpotQuote,
  ): Promise<ReturnType<typeof roundCost>> {
    assertBaseState(quote.operation as SpotOperation, version.status);
    if (quote.operation === 'generate_another') assertGenerateAnotherCap(version.rounds);
    const compiled = version.compiled as unknown as SpotCompiled;
    assertRegionFree({
      region: document.region,
      coverage: document.coverage.regions,
      art: document.art,
      beats: document.beats,
    });
    const round = roundCost({ document, audioMs: compiled.totalMs });
    this.providers.resolve(round.plan.engine.key);
    assertVersionCostCeiling({
      tier: spot.tier,
      spentUsd: await this.ledger.versionSpentUsd(version.id),
      roundUsd: round.clipsUsd,
    });
    return round;
  }

  /** `false` = outra confirmação da mesma cotação venceu a corrida (o chamador devolve o replay). */
  private async apply(
    manager: EntityManager,
    ctx: {
      spot: McSpot;
      version: McSpotVersion;
      document: SpotDocument;
      quote: McSpotQuote;
      dto: SpotConfirmDto;
      round: ReturnType<typeof roundCost>;
    },
  ): Promise<boolean> {
    const { spot, version, quote } = ctx;
    const claimed = await manager
      .createQueryBuilder()
      .update(McSpotQuote)
      .set({ confirmedAt: new Date(), resultVersionId: version.id })
      .where('id = :id AND "confirmedAt" IS NULL', { id: quote.id })
      .execute();
    if ((claimed.affected ?? 0) !== 1) return false;
    const roundNumber = version.rounds;
    const moved = await this.state.move(manager, {
      spotId: spot.id,
      versionId: version.id,
      from: version.status as SpotStatus,
      to: 'generating',
      expectedRevision: ctx.dto.expectedRevision,
      patch: {
        rounds: roundNumber + 1,
        ownCredits: version.ownCredits + quote.credits,
        accumulatedCredits: version.accumulatedCredits + quote.credits,
        failure: null,
      },
    });
    if (!moved) {
      throw new ConflictException({
        code: 'SPOT_INVALID_STATE',
        message: 'Este vídeo não está num estado que permita esta ação.',
        details: { status: version.status },
      });
    }
    await this.openRound(manager, { ...ctx, roundNumber });
    return true;
  }

  /** Candidatos pendentes + uma execução por candidato + o job do worker (na mesma transação). */
  private async openRound(
    manager: EntityManager,
    ctx: {
      spot: McSpot;
      version: McSpotVersion;
      document: SpotDocument;
      quote: McSpotQuote;
      round: ReturnType<typeof roundCost>;
      roundNumber: number;
    },
  ): Promise<void> {
    const { spot, version, roundNumber } = ctx;
    const specs = buildRoundCandidates({
      versionId: version.id,
      round: roundNumber,
      preset: ctx.document.plan.preset,
      plan: ctx.round.plan,
    });
    for (const spec of specs) {
      const { variantIndex: _ignored, ...columns } = spec;
      const execution = await manager.save(
        manager.create(McSpotExecution, {
          spotId: spot.id,
          versionId: version.id,
          kind: 'clip',
          round: roundNumber,
          inputHash: createHash('sha256')
            .update(`${version.compileHash ?? ''}:${roundNumber}:${spec.idx}:${spec.variant}`)
            .digest('hex'),
          status: 'queued',
          meta: { quoteId: ctx.quote.id, variantIndex: spec.variantIndex },
        }),
      );
      const candidate = await manager.save(
        manager.create(McSpotCandidate, {
          ...columns,
          spotId: spot.id,
          versionId: version.id,
          executionId: execution.id,
        }),
      );
      await manager.update(McSpotExecution, { id: execution.id }, { candidateId: candidate.id });
    }
    await this.queue.publish(
      QUEUES.MC_SPOT,
      { kind: 'clip', spotId: spot.id, versionId: version.id, round: roundNumber },
      {
        manager,
        expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
        singletonKey: `spot-clip:${version.id}:${roundNumber}`,
      },
    );
  }

  private async replay(spot: McSpot): Promise<SpotCommandResult> {
    return this.result(spot, true);
  }

  private async result(spot: McSpot, replayed: boolean): Promise<SpotCommandResult> {
    const fresh = await findOwnedSpot(this.dataSource, spot.userId, spot.id);
    return { view: await this.views.load(fresh), replayed };
  }
}
