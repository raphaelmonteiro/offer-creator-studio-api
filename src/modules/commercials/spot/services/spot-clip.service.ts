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
import { mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { spotEngines } from '../domain/spot-engine-config';
import { composedClipOf } from '../domain/spot-composed-clip-of';
import { roundCost } from '../domain/spot-quote';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { ClipContext, SpotClipCandidateService } from './spot-clip-candidate.service';
import { isIdempotentProvider, setSubmitted, submitRefusedForSure } from './spot-clip-asset';
import { scheduleNextClipPoll } from './spot-clip-poll';
import { SpotClipInputsService } from './spot-clip-inputs.service';
import {
  candidatePrompt,
  roundMetaOf,
  savedInputsOf,
  SubmitRound,
  uploadsOf,
  withComposed,
} from './spot-clip-round-meta';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { SpotExecutionService } from './spot-execution.service';
import { SpotRoundFinisher } from './spot-round-finisher';

export interface SpotClipJob {
  spotId: string;
  versionId: string;
  round: number;
  /** Nº do poll (re-enfileirado com atraso); ausente = 1º passo (submit). */
  poll?: number;
  /** Execução do job com falha transitória (1ª = ausente); a 4ª fecha a rodada (design 12.2, D47). */
  attempt?: number;
}

/** Execuções do job com fornecedor fora do ar (15/30/60 s entre elas, design 12.2). */
const TRANSIENT_MAX_RUNS = 4;
const TRANSIENT_BACKOFF_S = [15, 30, 60];
const ALERTING = new Set([PROVIDER_QUOTA_CODE, PROVIDER_AUTH_CODE]);

/**
 * Rodada de clipes do spot (design 15.2, worker `mc.spot`): sobe imagem e áudio UMA vez, submete as
 * tomadas da rodada em SÉRIE (uma, ou a segunda automática; falta de saldo numa nunca cobra a seguinte), acompanha por poll re-enfileirado,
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
    private readonly queue: AnimationQueueService,
    private readonly finisher: SpotRoundFinisher,
  ) {}

  /**
   * Falha do fornecedor (ou qualquer erro) NUNCA sobe ao pg-boss: repete com atraso próprio até
   * `TRANSIENT_MAX_RUNS` e depois fecha a rodada (tomadas não enviadas `failed`, versão em
   * `needs_attention`). Assim nenhuma execução fica `running` sem job vivo (QA B2, D47).
   */
  async runRound(job: SpotClipJob): Promise<void> {
    try {
      await this.runOnce(job);
    } catch (err) {
      await this.onRoundError(job, err);
    }
  }

  private async runOnce(job: SpotClipJob): Promise<void> {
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

  private async onRoundError(job: SpotClipJob, err: unknown): Promise<void> {
    const run = job.attempt ?? 1;
    if (run >= TRANSIENT_MAX_RUNS) {
      this.logger.warn(
        `Spot ${job.spotId}: rodada ${job.round} encerrada (${(err as Error).message})`,
      );
      return this.abortRound(job, err);
    }
    await this.queue.publish(
      QUEUES.MC_SPOT,
      { ...job, kind: 'clip', attempt: run + 1 },
      {
        startAfterSeconds: TRANSIENT_BACKOFF_S[run - 1],
        singletonKey: `spot-clip:${job.versionId}:${job.round}:p${job.poll ?? 0}:t${run + 1}`,
        expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
      },
    );
  }

  /** Esgotou as repetições: o que ainda não saiu do estúdio falha com o motivo; a rodada fecha. */
  async abortRound(job: SpotClipJob, err: unknown): Promise<void> {
    const spot = await this.dataSource.getRepository(McSpot).findOneBy({ id: job.spotId });
    const version = await this.dataSource
      .getRepository(McSpotVersion)
      .findOneBy({ id: job.versionId, spotId: job.spotId });
    if (!spot || !version || version.status !== 'generating') return;
    const contexts = await this.contexts(spot, version, job.round);
    const doomed = job.poll ? ['pending', 'generating'] : ['pending'];
    for (const ctx of contexts) {
      if (doomed.includes(ctx.candidate.status)) await this.finisher.abortCandidate(ctx, err);
    }
    if (job.poll) return this.finisher.finish(version, job.round);
    await this.pollOrFinish({ ...job, attempt: undefined }, version, contexts);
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
        composed: composedClipOf(document, savedInputsOf(execution)),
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
    let round: SubmitRound | null;
    try {
      round = await this.prepare(todo, document);
    } catch (err) {
      if (err instanceof TransientProviderError) throw err;
      for (const ctx of todo) await this.candidates.failCandidate(ctx, err);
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

  /** Imagem/áudio montados e enviados uma vez; as URLs ficam na execução (reentrega = mesmo corpo). */
  private async prepare(todo: ClipContext[], document: SpotDocument) {
    const first = todo[0];
    const saved = uploadsOf(first.execution);
    const savedInputs = savedInputsOf(first.execution);
    // reentrega: URLs e leitura da entrada já guardadas, nenhuma conferência de visão paga de novo (R33)
    if (saved && savedInputs) {
      withComposed(todo, document, savedInputs);
      return { inputs: savedInputs, uploads: saved };
    }
    const inputs = await this.inputs.build({
      userId: first.spot.userId,
      spotId: first.spot.id,
      versionId: first.version.id,
      document,
      compiled: first.compiled,
      engine: first.engine,
    });
    const uploads =
      saved ?? (await first.provider.upload({ image: inputs.image, audio: inputs.audio }));
    withComposed(todo, document, roundMetaOf(inputs));
    for (const ctx of todo) {
      ctx.execution.meta = { ...ctx.execution.meta, uploads, roundInputs: roundMetaOf(inputs) };
      await this.executions.patch(ctx.execution.id, { meta: ctx.execution.meta });
    }
    return { inputs, uploads };
  }

  /** `null` = seguiu; erro terminal de saldo/chave devolvido para parar a série. */
  private async submitOne(
    ctx: ClipContext,
    round: SubmitRound,
  ): Promise<TerminalProviderError | null> {
    const prompt = candidatePrompt(ctx, round.inputs);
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

  /**
   * D48. Recusa que o status prova (4xx definitivo, saldo, chave): `submitted=false`, a tomada pode
   * sair de novo. Falha transitória: na Hedra o reenvio é idempotente (`submitted=false`, o job
   * repete); no fal é ambígua, então fecha `failed` com `submitted=true` (`provider_response_lost`,
   * custo estimado, sem estorno) e nunca reenvia.
   */
  private async onSubmitError(
    ctx: ClipContext,
    err: unknown,
  ): Promise<TerminalProviderError | null> {
    if (err instanceof TransientProviderError) {
      if (!isIdempotentProvider(ctx.engine.provider)) {
        const lost = new TerminalProviderError(
          'Submit sem resposta confirmada: pode ter sido cobrado; sem reenvio',
          'provider_response_lost',
        );
        await this.finisher.abortCandidate(ctx, lost);
        return null;
      }
      await setSubmitted(this.executions, ctx, false);
      throw err;
    }
    if (!(err instanceof TerminalProviderError)) throw err;
    if (submitRefusedForSure(err)) await setSubmitted(this.executions, ctx, false);
    await this.candidates.failCandidate(ctx, err);
    return ALERTING.has(err.code) ? err : null;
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
    if (waiting) return scheduleNextClipPoll(this.queue, job);
    await this.finisher.finish(version, job.round);
  }
}
