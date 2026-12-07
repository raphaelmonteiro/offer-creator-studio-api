import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';

/**
 * Estorno dos créditos de uma rodada sem custo real (D41 estendida por D46): entrada recusada
 * pelo worker (texto, recorte, arquivo ausente), estúdio fora do ar, sem saldo ou chave inválida.
 * O `confirm` cobra a cotação na hora; se nenhuma linha de clipe teve custo real (> 0 ou
 * desconhecido), a cobrança volta inteira. Idempotente: a marca `refundedCredits` na 1ª execução
 * da rodada impede devolver duas vezes na reentrega do job.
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
    /** R54: a transação que fecha a rodada; sem ela o estorno abre a sua. */
    manager?: EntityManager;
  }): Promise<number> {
    const first = args.executions[0];
    const quoteId = (first?.meta as { quoteId?: string } | null)?.quoteId;
    if (!first || !quoteId) return 0;
    if (await this.hasSpentClipCalls(args.candidateIds)) return 0;
    const apply = async (manager: EntityManager): Promise<number> => {
      const execution = await manager.findOneOrFail(McSpotExecution, {
        where: { id: first.id },
        lock: { mode: 'pessimistic_write' },
      });
      const meta = (execution.meta ?? {}) as Record<string, unknown>;
      if (meta.refundedCredits != null) return 0;
      const charged = await this.chargedCredits(manager, meta, quoteId);
      if (charged <= 0) return 0;
      const version = await manager.findOneByOrFail(McSpotVersion, { id: args.versionId });
      await manager.update(
        McSpotVersion,
        { id: version.id },
        {
          ownCredits: Math.max(0, version.ownCredits - charged),
          accumulatedCredits: Math.max(0, version.accumulatedCredits - charged),
        },
      );
      await manager.update(
        McSpotExecution,
        { id: execution.id },
        { meta: { ...meta, refundedCredits: charged } },
      );
      return charged;
    };
    const credits = args.manager
      ? await apply(args.manager)
      : await this.dataSource.transaction(apply);
    if (credits > 0) {
      this.logger.warn(
        `Versão ${args.versionId}: ${credits} crédito(s) estornado(s), rodada recusada antes de gastar`,
      );
    }
    return credits;
  }

  /** O que se cobrou pela execução: a segunda tomada automática guarda o dela; a rodada, o da cotação. */
  private async chargedCredits(
    manager: EntityManager,
    meta: Record<string, unknown>,
    quoteId: string,
  ): Promise<number> {
    if (meta.retakeCredits) return Number(meta.retakeCredits);
    const quote = await manager.findOneBy(McSpotQuote, { id: quoteId });
    return quote?.credits ?? 0;
  }

  /** Custo real = linha não recusada com `actualUsd` > 0 ou ainda desconhecido (`null`). */
  private async hasSpentClipCalls(candidateIds: string[]): Promise<boolean> {
    if (candidateIds.length === 0) return false;
    const rows = (await this.dataSource.query(
      `SELECT 1 FROM "mc_provider_calls"
        WHERE "kind" = 'clip' AND "candidateId" = ANY($1::uuid[])
          AND "result" <> 'refused' AND COALESCE("actualUsd", 1) > 0 LIMIT 1`,
      [candidateIds],
    )) as unknown[];
    return rows.length > 0;
  }
}

/**
 * `retry` de tomada estornada: a rodada volta a gastar, então o crédito devolvido volta à versão
 * (a mesma cotação já confirmada; nunca cotação nova). Sem marca `refundedCredits`, não faz nada.
 */
export async function reapplyRefund(
  manager: EntityManager,
  args: { versionId: string; round: number },
): Promise<number> {
  const rows = await manager.find(McSpotExecution, {
    where: { versionId: args.versionId, round: args.round },
  });
  let credits = 0;
  for (const row of rows) {
    const meta = (row.meta ?? {}) as Record<string, unknown>;
    const refunded = Number(meta.refundedCredits ?? 0);
    if (refunded <= 0) continue;
    credits += refunded;
    const rest = { ...meta };
    delete rest.refundedCredits;
    await manager.update(McSpotExecution, { id: row.id }, { meta: rest });
  }
  if (credits > 0) {
    const version = await manager.findOneByOrFail(McSpotVersion, { id: args.versionId });
    await manager.update(
      McSpotVersion,
      { id: version.id },
      {
        ownCredits: version.ownCredits + credits,
        accumulatedCredits: version.accumulatedCredits + credits,
      },
    );
  }
  return credits;
}
