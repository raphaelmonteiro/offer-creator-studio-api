import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TransientProviderError } from '../../../../shared/providers/provider-errors';
import { reviewStatusFor } from '../domain/spot-review';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotAutoRetakeService } from './spot-auto-retake.service';
import { ClipContext, SpotClipCandidateService } from './spot-clip-candidate.service';
import { setSubmitted } from './spot-clip-asset';
import { roundFailure } from './spot-clip-round-meta';
import { SpotExecutionService } from './spot-execution.service';
import { findResettableTakes } from './spot-resettable';
import { spotFailureFrom } from './spot-failure';
import { SpotLedgerService } from './spot-ledger.service';
import { SpotRefundService } from './spot-refund.service';
import { SpotStateService } from './spot-state.service';

/**
 * Fecha a rodada de clipes: ≥ 1 tomada pronta → `in_review`; nenhuma → `needs_attention` com o
 * texto do catálogo e, se nenhuma chamada teve custo real, estorno dos créditos (D41/D46). Pronta
 * mas nenhuma escolhível (enquadramento reprovado em nenhuma rodada) → `rejected`. Também fecha uma
 * tomada abandonada pelo job (fornecedor fora do ar depois das repetições).
 */
@Injectable()
export class SpotRoundFinisher {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly refunds: SpotRefundService,
    private readonly ledger: SpotLedgerService,
    private readonly candidates: SpotClipCandidateService,
    private readonly executions: SpotExecutionService,
    private readonly retakes: SpotAutoRetakeService,
  ) {}

  async finish(version: McSpotVersion, round: number): Promise<void> {
    const all = await this.dataSource
      .getRepository(McSpotCandidate)
      .findBy({ versionId: version.id });
    const rows = all.filter((r) => r.round === round);
    if (rows.some((r) => r.status === 'pending' || r.status === 'generating')) return;
    if (await this.retakes.open(version, rows)) return;
    const ready = rows.some((r) => r.status === 'ready');
    const failure = ready ? null : roundFailure(rows);
    const base = { spotId: version.spotId, versionId: version.id };
    const unspent = ready
      ? await this.lostRetake(version.id, rows)
      : await this.refundArgs(version.id, rows);
    // D49: informativo; o `retry` revalida no servidor com a mesma regra (`findResettableTakes`)
    if (failure) {
      const resettable = await findResettableTakes(this.dataSource, version.id, round);
      Object.assign(failure, {
        // D50 item 4: clipe recusado por conteúdo (ajustar_cena) não se repete
        retryAvailable: failure.action !== 'ajustar_cena' && resettable.length > 0,
        stage: 'clips',
      });
    }
    // R54: o estorno vai na mesma transação do fechamento; um `retry` não corre entre os dois
    await this.dataSource.transaction(async (manager) => {
      await this.state.move(manager, {
        ...base,
        from: 'generating',
        to: ready ? 'in_review' : 'needs_attention',
        ...(failure ? { patch: { failure } } : {}),
      });
      if (ready && reviewStatusFor(all) === 'rejected') {
        await this.state.move(manager, { ...base, from: 'in_review', to: 'rejected' });
      }
      if (unspent) await this.refunds.refundUnstartedRound({ ...unspent, manager });
    });
  }

  /** A segunda tomada automática que falhou: o crédito dela volta (se não gastou), e a primeira segue em avaliação. */
  private async lostRetake(versionId: string, rows: McSpotCandidate[]) {
    const failed = rows.filter((r) => r.idx > 0 && r.status === 'failed');
    if (failed.length === 0) return null;
    const args = await this.refundArgs(versionId, failed);
    const [execution] = args.executions;
    return (execution?.meta as { retakeCredits?: number } | null)?.retakeCredits ? args : null;
  }

  /** D46: rodada sem tomada pronta e sem custo real em nenhuma chamada devolve os créditos do `confirm`. */
  private async refundArgs(versionId: string, rows: McSpotCandidate[]) {
    const sorted = [...rows].sort((a, b) => a.idx - b.idx);
    const executions: McSpotExecution[] = [];
    for (const row of sorted) {
      const found = row.executionId
        ? await this.dataSource.getRepository(McSpotExecution).findOneBy({ id: row.executionId })
        : null;
      if (found) executions.push(found);
    }
    return { versionId, executions, candidateIds: sorted.map((r) => r.id) };
  }

  /**
   * Tomada que o job desistiu de enviar/acompanhar: a linha do ledger fecha (`refused`, custo 0,
   * quando o estúdio nunca aceitou o envio; `failed`, custo desconhecido, quando pode ter saído,
   * inclusive 5xx/timeout ambíguo esgotado, que marca `submitted=true`) e
   * a tomada falha com o motivo do catálogo.
   */
  async abortCandidate(ctx: ClipContext, err: unknown): Promise<void> {
    const callId = await this.ledger.callIdFor(ctx.execution.id, 'clip', ctx.execution.attempt);
    if (callId) {
      const ambiguous = err instanceof TransientProviderError;
      // D48: 5xx/timeout ambíguo esgotado = sem prova de que nada foi cobrado (failed, sem estorno nem retry)
      if (ambiguous) await setSubmitted(this.executions, ctx, true);
      const submitted = (ctx.execution.meta as { submitted?: boolean } | null)?.submitted;
      const neverAccepted = !ctx.candidate.providerRequestId && !submitted;
      await this.ledger.settlePaidCall(callId, {
        result: neverAccepted ? 'refused' : 'failed',
        failureCode: spotFailureFrom(err).failure.code,
      });
    }
    await this.candidates.failCandidate(ctx, err);
  }
}
