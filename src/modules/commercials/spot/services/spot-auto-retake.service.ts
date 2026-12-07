import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { SpotCompiled } from '../domain/spot-compiled';
import { ceilCredits } from '../domain/spot-credits';
import type { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { SpotRuleError } from '../domain/spot-errors';
import { assertVersionCostCeiling, roundCost } from '../domain/spot-quote';
import { takeHasAlert } from '../domain/spot-take-alert';
import { usd6 } from '../domain/spot-usd';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotLedgerService } from './spot-ledger.service';
import { SpotRoundOpener } from './spot-round-opener';

/** O que a segunda tomada herda da execução da primeira. */
const REUSED = ['quoteId', 'uploads', 'roundInputs'] as const;

type RetakeCost = ReturnType<typeof roundCost>;

/**
 * A segunda tomada automática: a rodada envia uma só; se ela fica pronta com alerta (`takeHasAlert`), sai outra, cobrada
 * pelo preço de uma tomada, sem passar da trava de gasto da versão.
 */
@Injectable()
export class SpotAutoRetakeService {
  private readonly logger = new Logger(SpotAutoRetakeService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly opener: SpotRoundOpener,
    private readonly ledger: SpotLedgerService,
  ) {}

  /** `true`: há uma segunda tomada a caminho, e a rodada continua aberta. */
  async open(version: McSpotVersion, rows: McSpotCandidate[]): Promise<boolean> {
    const [first] = rows;
    if (rows.length !== 1 || first.status !== 'ready' || !takeHasAlert(first)) return false;
    const document = migrateSpotDocument(version.document);
    const compiled = version.compiled as unknown as SpotCompiled;
    const cost = roundCost({ document, audioMs: compiled.totalMs });
    if (!(await this.fitsVersion(version.id, document.tier, cost))) return false;
    return this.dataSource.transaction((manager) => this.openLocked(manager, first, cost));
  }

  private async fitsVersion(
    versionId: string,
    tier: SpotDocument['tier'],
    cost: RetakeCost,
  ): Promise<boolean> {
    try {
      assertVersionCostCeiling({
        tier,
        spentUsd: await this.ledger.versionSpentUsd(versionId),
        roundUsd: cost.clipsUsd,
      });
      return true;
    } catch (err) {
      if (!(err instanceof SpotRuleError)) throw err;
      this.logger.warn(`Versão ${versionId}: sem segunda tomada, trava de gasto atingida`);
      return false;
    }
  }

  /** Com a versão travada: a reentrega do job não abre (nem cobra) uma terceira. */
  private async openLocked(
    manager: EntityManager,
    first: McSpotCandidate,
    cost: RetakeCost,
  ): Promise<boolean> {
    const version = await manager.findOneOrFail(McSpotVersion, {
      where: { id: first.versionId },
      lock: { mode: 'pessimistic_write' },
    });
    if (version.status !== 'generating') return false;
    const slot = { versionId: version.id, round: first.round };
    if ((await manager.countBy(McSpotCandidate, slot)) > 1) return true;
    const execution = await manager.findOneByOrFail(McSpotExecution, {
      id: first.executionId as string,
    });
    const meta = (execution.meta ?? {}) as Record<string, unknown>;
    const credits = ceilCredits(usd6(cost.clipsUsd + cost.visionUsd));
    await manager.update(
      McSpotVersion,
      { id: version.id },
      {
        ownCredits: version.ownCredits + credits,
        accumulatedCredits: version.accumulatedCredits + credits,
      },
    );
    await this.opener.openRetake(manager, {
      spotId: version.spotId,
      versionId: version.id,
      compileHash: version.compileHash,
      document: migrateSpotDocument(version.document),
      quoteId: String(meta.quoteId ?? 'auto'),
      roundNumber: first.round,
      round: cost,
      reuse: Object.fromEntries(REUSED.flatMap((key) => (meta[key] ? [[key, meta[key]]] : []))),
      credits,
    });
    return true;
  }
}
