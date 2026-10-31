import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CommercialsService } from '../../commercials.service';
import { McKitProviderCost } from '../../domain/mc-kit-costs';
import { MC_KIT_COST_EVENT, recordKitProviderCost } from '../../services/mc-kit-costs';
import { roundUsd, settleCost, SettleInput } from '../domain/spot-ledger-rules';
import { ProviderCallKind, ProviderCallProvider } from '../entities/mc-provider-call.entity';

/**
 * Linhas afetadas por um `UPDATE ... RETURNING` via `query()`: no TypeORM 0.3 com `pg`, `UPDATE`
 * devolve `[linhas, rowCount]` (e `INSERT`, só as linhas). Tratar o retorno como lista de linhas
 * dá sempre "2" e fecha a mesma chamada duas vezes (R1 da revisão).
 */
export function updatedRowCount(result: unknown): number {
  if (!Array.isArray(result)) return 0;
  if (typeof result[1] === 'number') return result[1];
  return Array.isArray(result[0]) ? result[0].length : result.length;
}

/** Vínculos da chamada: spot (versão/execução/candidato/cotação) ou kit/Bíblia (imagens). */
export interface PaidCallLinks {
  spotId?: string | null;
  versionId?: string | null;
  candidateId?: string | null;
  executionId?: string | null;
  kitId?: string | null;
  bibleVersionId?: string | null;
  quoteId?: string | null;
}

export interface RecordPaidCallInput {
  userId: string;
  kind: ProviderCallKind;
  provider: ProviderCallProvider;
  model: string;
  attempt?: number;
  /** US$ calculado no submit (tarifa × quantidade). */
  estimatedUsd: number;
  providerRequestId?: string | null;
  meta?: Record<string, unknown> | null;
  links?: PaidCallLinks;
}

/**
 * Ledger por chamada paga (design 9.1): ÚNICO escritor de `mc_provider_calls`.
 * `recordPaidCall` abre a linha (`pending`, estimado) e devolve o id; `settlePaidCall`
 * fecha a MESMA linha com o resultado e o custo real. Reentrega do job (mesmo
 * executionId+kind+attempt) reaproveita a linha, nunca duplica. Cada abertura gera
 * um evento `provider_cost` em `mc_events` (trilha de auditoria existente).
 */
@Injectable()
export class SpotLedgerService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly commercials: CommercialsService,
  ) {}

  async recordPaidCall(input: RecordPaidCallInput, manager?: EntityManager): Promise<string> {
    const run = manager ?? this.dataSource.manager;
    const l = input.links ?? {};
    const rows = (await run.query(
      `INSERT INTO "mc_provider_calls"
         ("userId","spotId","versionId","candidateId","executionId","kitId","bibleVersionId","quoteId",
          "kind","provider","model","attempt","estimatedUsd","providerRequestId","meta")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT ("executionId","kind","attempt") WHERE "executionId" IS NOT NULL
       DO UPDATE SET "providerRequestId" = COALESCE(EXCLUDED."providerRequestId", "mc_provider_calls"."providerRequestId")
       RETURNING "id", (xmax = 0) AS "inserted"`,
      [
        input.userId,
        l.spotId ?? null,
        l.versionId ?? null,
        l.candidateId ?? null,
        l.executionId ?? null,
        l.kitId ?? null,
        l.bibleVersionId ?? null,
        l.quoteId ?? null,
        input.kind,
        input.provider,
        input.model,
        input.attempt ?? 1,
        roundUsd(input.estimatedUsd),
        input.providerRequestId ?? null,
        input.meta ? JSON.stringify(input.meta) : null,
      ],
    )) as Array<{ id: string; inserted: boolean }>;
    const { id, inserted } = rows[0];
    // reentrega devolve a linha existente (`inserted = false`): o evento de auditoria já foi gravado
    if (inserted) await this.audit(run, input, id);
    return id;
  }

  /**
   * Fecha a linha. Linha já fechada não é reaberta (reentrega): o UPDATE só age em
   * `pending`. `kitCost` (imagens do kit/Bíblia) também alimenta o gravador do kit
   * existente, para `GET kits/:id` continuar somando tudo.
   */
  async settlePaidCall(
    id: string,
    settle: SettleInput,
    options: {
      manager?: EntityManager;
      kit?: { id: string; userId: string; cost: McKitProviderCost };
    } = {},
  ): Promise<boolean> {
    const run = options.manager ?? this.dataSource.manager;
    const cost = settleCost(settle);
    const result: unknown = await run.query(
      `UPDATE "mc_provider_calls" SET
         "result" = $2, "failureCode" = $3,
         "providerRequestId" = COALESCE($4, "providerRequestId"),
         "actualUsd" = $5, "costSource" = $6, "estimate" = $7,
         "billableUnits" = $8, "billedSeconds" = $9,
         "meta" = COALESCE("meta", '{}'::jsonb) || COALESCE($10::jsonb, '{}'::jsonb),
         "settledAt" = now()
       WHERE "id" = $1 AND "result" = 'pending'
       RETURNING "id"`,
      [
        id,
        settle.result,
        settle.failureCode ?? null,
        settle.providerRequestId ?? null,
        cost.actualUsd == null ? null : roundUsd(cost.actualUsd),
        cost.costSource,
        cost.estimate,
        settle.billableUnits ?? null,
        settle.billedSeconds ?? null,
        settle.meta ? JSON.stringify(settle.meta) : null,
      ],
    );
    const changed = updatedRowCount(result) > 0;
    if (changed && options.kit) {
      const { id: kitId, userId, cost: kitCost } = options.kit;
      await recordKitProviderCost(run, this.commercials, { id: kitId, userId }, kitCost, {
        ledgerCallId: id,
      });
    }
    return changed;
  }

  /** Id da linha de uma chamada (reentrega/poll em outro job): `null` se nunca foi aberta. */
  async callIdFor(
    executionId: string,
    kind: ProviderCallKind,
    attempt: number,
  ): Promise<string | null> {
    const rows = (await this.dataSource.query(
      `SELECT "id" FROM "mc_provider_calls" WHERE "executionId" = $1 AND "kind" = $2 AND "attempt" = $3`,
      [executionId, kind, attempt],
    )) as Array<{ id: string }>;
    return rows[0]?.id ?? null;
  }

  /** Grava o id do job do fornecedor na linha ainda aberta (o poll e a conciliação o usam). */
  async attachRequestId(id: string, providerRequestId: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE "mc_provider_calls" SET "providerRequestId" = $2 WHERE "id" = $1 AND "result" = 'pending'`,
      [id, providerRequestId],
    );
  }

  /**
   * US$ já registrado dos clipes e da inspeção da versão (real quando o fornecedor informou, senão
   * a estimativa): base da rede de segurança por versão (design 9.4 b).
   */
  async versionSpentUsd(versionId: string, manager?: EntityManager): Promise<number> {
    const run = manager ?? this.dataSource.manager;
    const rows = (await run.query(
      `SELECT COALESCE(SUM(COALESCE("actualUsd", "estimatedUsd")), 0)::text AS "usd"
         FROM "mc_provider_calls"
        WHERE "versionId" = $1 AND "kind" IN ('clip', 'vision') AND "result" <> 'refused'`,
      [versionId],
    )) as Array<{ usd: string }>;
    return Number(rows[0]?.usd ?? 0);
  }

  /** Evento por linha do spot; imagens do kit/Bíblia já geram o seu em `recordKitProviderCost`. */
  private async audit(run: EntityManager, input: RecordPaidCallInput, id: string): Promise<void> {
    const spotId = input.links?.spotId;
    if (!spotId) return;
    await this.commercials.appendEvent(run, {
      userId: input.userId,
      refKind: 'spot',
      refId: spotId,
      kind: MC_KIT_COST_EVENT,
      detail: {
        ledgerCallId: id,
        kind: input.kind,
        provider: input.provider,
        model: input.model,
        estimatedUsd: input.estimatedUsd,
      },
    });
  }
}
