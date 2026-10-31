import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import {
  mcExpireForQueue,
  MC_FIRST_POLL_DELAY_S,
  mcPollBackoffS,
} from '../../domain/mc-pipeline.config';
import { mcFailurePresentation } from '../../domain/mc-failure-messages';
import { SpotCompiled } from '../domain/spot-compiled';
import { reviewStatusFor } from '../domain/spot-review';
import { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { spotEngines } from '../domain/spot-engine-config';
import { roundCost } from '../domain/spot-quote';
import { buildPresetPrompt } from '../domain/spot-presets';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { ClipContext, SpotClipCandidateService } from './spot-clip-candidate.service';
import { RoundInputs, SpotClipInputsService } from './spot-clip-inputs.service';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { SpotExecutionService } from './spot-execution.service';
import { SpotRefundService } from './spot-refund.service';
import { SpotStateService } from './spot-state.service';

export interface SpotClipJob {
  spotId: string;
  versionId: string;
  round: number;
  /** Nº do poll (re-enfileirado com atraso); ausente = 1º passo (submit). */
  poll?: number;
}

/** Tentativas do submit com fornecedor fora do ar (15/30/60 s, design 12.2). */
const SUBMIT_TRANSIENT_MAX = 4;
const ALERTING = new Set([PROVIDER_QUOTA_CODE, PROVIDER_AUTH_CODE]);

/**
 * Rodada de clipes do spot (design 15.2, worker `mc.spot`): sobe imagem e áudio UMA vez, submete as
 * duas tomadas em SÉRIE (falta de saldo na 1ª nunca cobra a 2ª), acompanha por poll re-enfileirado,
 * grava o clipe e fecha a rodada: ≥ 1 pronta → `in_review`; nenhuma → `needs_attention` com o texto
 * do catálogo (nunca 402/503 ao cliente). Reentrega do job retoma o que falta, sem reenviar o que
 * já tem `providerRequestId`.
 */
@Injectable()
export class SpotClipService {
  private readonly logger = new Logger(SpotClipService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly providers: SpotClipProviderResolver,
    private readonly inputs: SpotClipInputsService,
    private readonly candidates: SpotClipCandidateService,
    private readonly executions: SpotExecutionService,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
    private readonly refunds: SpotRefundService,
  ) {}

  async runRound(job: SpotClipJob): Promise<void> {
    const spot = await this.dataSource.getRepository(McSpot).findOneBy({ id: job.spotId });
    const version = await this.dataSource
      .getRepository(McSpotVersion)
      .findOneBy({ id: job.versionId, spotId: job.spotId });
    if (!spot || !version || version.status !== 'generating') return;
    const contexts = await this.contexts(spot, version, job.round);
    if (contexts.length === 0) return;
    const document = migrateSpotDocument(version.document);
    await this.submitPending(contexts, document);
    await this.pollOrFinish(job, version, contexts);
  }

  /** Um contexto por candidato da rodada ainda não terminado, com motor, execução e provedor. */
  private async contexts(
    spot: McSpot,
    version: McSpotVersion,
    round: number,
  ): Promise<ClipContext[]> {
    const compiled = version.compiled as unknown as SpotCompiled;
    const candidates = await this.dataSource
      .getRepository(McSpotCandidate)
      .find({ where: { versionId: version.id, round }, order: { idx: 'ASC' } });
    const document = migrateSpotDocument(version.document);
    const requestAudioMs = roundCost({ document, audioMs: compiled.totalMs }).plan.requestAudioMs;
    const out: ClipContext[] = [];
    for (const candidate of candidates) {
      const execution = candidate.executionId
        ? await this.dataSource
            .getRepository(McSpotExecution)
            .findOneBy({ id: candidate.executionId })
        : null;
      if (!execution) continue;
      await this.executions.resume(execution.id);
      out.push({
        spot,
        version,
        compiled,
        document,
        candidate,
        execution,
        provider: this.providers.resolve(candidate.engineKey),
        engine: spotEngines()[candidate.engineKey],
        requestAudioMs,
      });
    }
    return out;
  }

  /** Submete, em série, cada candidato sem `providerRequestId`; entrada montada e enviada uma vez. */
  private async submitPending(contexts: ClipContext[], document: SpotDocument): Promise<void> {
    const todo = contexts.filter(
      (c) => c.candidate.status === 'pending' && !c.candidate.providerRequestId,
    );
    if (todo.length === 0) return;
    let round: { inputs: RoundInputs; uploads: NonNullable<ReturnType<typeof uploadsOf>> } | null;
    try {
      round = await this.prepare(todo, document);
    } catch (err) {
      if (err instanceof TransientProviderError) throw err;
      for (const ctx of todo) await this.candidates.failCandidate(ctx, err);
      await this.refundRefused(todo);
      return;
    }
    if (!round) return;
    for (const [i, ctx] of todo.entries()) {
      const stop = await this.submitOne(ctx, round);
      if (stop) {
        for (const rest of todo.slice(i + 1)) await this.candidates.failCandidate(rest, stop);
        return;
      }
    }
  }

  /** D41: entrada recusada antes de qualquer chamada paga devolve os créditos cobrados no `confirm`. */
  private refundRefused(todo: ClipContext[]): Promise<number> {
    return this.refunds.refundUnstartedRound({
      versionId: todo[0].version.id,
      executions: todo.map((c) => c.execution),
      candidateIds: todo.map((c) => c.candidate.id),
    });
  }

  /** Imagem/áudio montados e enviados uma vez; as URLs ficam na execução (reentrega = mesmo corpo). */
  private async prepare(todo: ClipContext[], document: SpotDocument) {
    const first = todo[0];
    const saved = uploadsOf(first.execution);
    const inputs = await this.inputs.build({
      userId: first.spot.userId,
      spotId: first.spot.id,
      versionId: first.version.id,
      document,
      compiled: first.compiled,
      engine: first.engine,
    });
    if (saved) return { inputs, uploads: saved };
    const uploads = await first.provider.upload({ image: inputs.image, audio: inputs.audio });
    for (const ctx of todo) {
      ctx.execution.meta = { ...ctx.execution.meta, uploads };
      await this.executions.patch(ctx.execution.id, { meta: ctx.execution.meta });
    }
    return { inputs, uploads };
  }

  /** `null` = seguiu; erro terminal de saldo/chave devolvido para parar a série. */
  private async submitOne(
    ctx: ClipContext,
    round: { inputs: RoundInputs; uploads: NonNullable<ReturnType<typeof uploadsOf>> },
  ): Promise<TerminalProviderError | null> {
    const document = migrateSpotDocument(ctx.version.document);
    const prompt = ctx.engine.prompt.supported
      ? buildPresetPrompt({
          preset: document.plan.preset,
          subject: document.character.subject,
          background: round.inputs.background,
          side: round.inputs.side,
          variantIndex: Number(
            (ctx.execution.meta as { variantIndex?: number })?.variantIndex ?? ctx.candidate.idx,
          ),
        })
      : null;
    try {
      await this.candidates.submit(ctx, {
        uploads: round.uploads,
        prompt,
        aspectRatio: round.inputs.aspectRatio,
      });
      return null;
    } catch (err) {
      return this.onSubmitError(ctx, err);
    }
  }

  private async onSubmitError(
    ctx: ClipContext,
    err: unknown,
  ): Promise<TerminalProviderError | null> {
    if (err instanceof TerminalProviderError) {
      await this.candidates.failCandidate(ctx, err);
      return ALERTING.has(err.code) ? err : null;
    }
    if (err instanceof TransientProviderError) {
      const failures =
        Number((ctx.execution.meta as { submitFailures?: number })?.submitFailures ?? 0) + 1;
      if (failures >= SUBMIT_TRANSIENT_MAX) {
        await this.candidates.failCandidate(ctx, err);
        return null;
      }
      await this.executions.patch(ctx.execution.id, {
        meta: { ...ctx.execution.meta, submitFailures: failures },
      });
    }
    throw err;
  }

  /** Poll de quem está gerando; sobrando em andamento, re-enfileira com atraso; senão fecha a rodada. */
  private async pollOrFinish(
    job: SpotClipJob,
    version: McSpotVersion,
    contexts: ClipContext[],
  ): Promise<void> {
    let waiting = false;
    const generating = await this.dataSource
      .getRepository(McSpotCandidate)
      .findBy({ versionId: version.id, round: job.round, status: 'generating' });
    for (const row of generating) {
      const ctx = contexts.find((c) => c.candidate.id === row.id);
      if (!ctx) continue;
      ctx.candidate = row;
      if ((await this.candidates.poll(ctx)) === 'in_progress') waiting = true;
    }
    if (waiting) return this.scheduleNextPoll(job);
    await this.finishRound(version, job.round);
  }

  private async scheduleNextPoll(job: SpotClipJob): Promise<void> {
    const next = (job.poll ?? 0) + 1;
    await this.queue.publish(
      QUEUES.MC_SPOT,
      { kind: 'clip', spotId: job.spotId, versionId: job.versionId, round: job.round, poll: next },
      {
        startAfterSeconds: next === 1 ? MC_FIRST_POLL_DELAY_S : mcPollBackoffS(next - 1),
        singletonKey: `spot-clip:${job.versionId}:${job.round}:p${next}`,
        expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
      },
    );
  }

  /**
   * ≥ 1 tomada pronta → `in_review`; nenhuma → `needs_attention` com o texto do catálogo. Pronta
   * mas nenhuma escolhível (todas com enquadramento reprovado, em nenhuma rodada) → `rejected`:
   * a única saída é "gerar outro".
   */
  private async finishRound(version: McSpotVersion, round: number): Promise<void> {
    const all = await this.dataSource
      .getRepository(McSpotCandidate)
      .findBy({ versionId: version.id });
    const rows = all.filter((r) => r.round === round);
    if (rows.some((r) => r.status === 'pending' || r.status === 'generating')) return;
    const ready = rows.some((r) => r.status === 'ready');
    const failure = ready ? null : this.roundFailure(rows);
    const base = { spotId: version.spotId, versionId: version.id };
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
    });
    if (failure)
      this.logger.warn(`Spot ${version.spotId}: rodada ${round} sem tomada (${failure.code})`);
  }

  /** Mesmo motivo nas duas tomadas → esse motivo (ex.: sem saldo); misto → "as duas gravações não saíram". */
  private roundFailure(rows: McSpotCandidate[]) {
    const codes = new Set(
      rows.map((r) => (r.failure as { code?: string } | null)?.code ?? 'unknown'),
    );
    const same = codes.size === 1 ? [...codes][0] : null;
    const known = same && rows[0].failure ? (rows[0].failure as Record<string, unknown>) : null;
    if (known)
      return { ...(known as { code: string; message: string }), at: new Date().toISOString() };
    const presentation = mcFailurePresentation('spot_candidates_failed');
    return {
      code: 'spot_candidates_failed',
      message: presentation?.message ?? '',
      action: presentation?.action ?? 'refazer',
      at: new Date().toISOString(),
    };
  }
}

function uploadsOf(execution: McSpotExecution) {
  const uploads = (execution.meta as { uploads?: { imageUrl: string; audioUrl: string } } | null)
    ?.uploads;
  return uploads?.imageUrl && uploads.audioUrl ? uploads : null;
}
