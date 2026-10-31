import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';

/**
 * Estorno dos créditos de uma rodada recusada pelo worker ANTES de qualquer chamada paga (D41:
 * texto na entrada, recorte do personagem, arquivo ausente). O `confirm` cobra a cotação na hora;
 * se não existe linha de clipe no ledger, nada foi gasto e a cobrança volta inteira. Idempotente:
 * a marca `refundedCredits` na 1ª execução da rodada impede devolver duas vezes na reentrega do job.
 */
@Injectable()
export class SpotRefundService {
  private readonly logger = new Logger(SpotRefundService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Devolve os créditos cobrados no `confirm` da rodada; `0` quando não há o que devolver. */
  async refundUnstartedRound(args: {
    versionId: string;
    executions: Array<Pick<McSpotExecution, 'id' | 'meta'>>;
    candidateIds: string[];
  }): Promise<number> {
    const first = args.executions[0];
    const quoteId = (first?.meta as { quoteId?: string } | null)?.quoteId;
    if (!first || !quoteId) return 0;
    if (await this.hasClipCalls(args.candidateIds)) return 0;
    const credits = await this.dataSource.transaction(async (manager) => {
      const execution = await manager.findOneOrFail(McSpotExecution, {
        where: { id: first.id },
        lock: { mode: 'pessimistic_write' },
      });
      const meta = (execution.meta ?? {}) as Record<string, unknown>;
      if (meta.refundedCredits != null) return 0;
      const quote = await manager.findOneBy(McSpotQuote, { id: quoteId });
      if (!quote || quote.credits <= 0) return 0;
      const version = await manager.findOneByOrFail(McSpotVersion, { id: args.versionId });
      await manager.update(
        McSpotVersion,
        { id: version.id },
        {
          ownCredits: Math.max(0, version.ownCredits - quote.credits),
          accumulatedCredits: Math.max(0, version.accumulatedCredits - quote.credits),
        },
      );
      await manager.update(
        McSpotExecution,
        { id: execution.id },
        { meta: { ...meta, refundedCredits: quote.credits } },
      );
      return quote.credits;
    });
    if (credits > 0) {
      this.logger.warn(
        `Versão ${args.versionId}: ${credits} crédito(s) estornado(s), rodada recusada antes de gastar`,
      );
    }
    return credits;
  }

  private async hasClipCalls(candidateIds: string[]): Promise<boolean> {
    if (candidateIds.length === 0) return false;
    const rows = (await this.dataSource.query(
      `SELECT 1 FROM "mc_provider_calls" WHERE "kind" = 'clip' AND "candidateId" = ANY($1::uuid[]) LIMIT 1`,
      [candidateIds],
    )) as unknown[];
    return rows.length > 0;
  }
}
