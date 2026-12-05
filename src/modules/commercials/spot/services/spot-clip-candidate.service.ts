import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import {
  TerminalProviderError,
  PROVIDER_QUOTA_CODE,
} from '../../../../shared/providers/provider-errors';
import { CommercialsService } from '../../commercials.service';
import { MC_POLL_TIMEOUT_MS } from '../../domain/mc-pipeline.config';
import { McStorageService } from '../../services/mc-storage.service';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import {
  SpotClipFailedError,
  SpotClipProvider,
  SpotClipResult,
  SpotClipUploads,
} from '../domain/spot-clip-provider';
import { SpotCompiled } from '../domain/spot-compiled';
import type { SpotClipComposed } from '../domain/spot-clip-composed';
import { SpotDocument } from '../domain/spot-document';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { spotEngineMockScenario } from './spot-engine-mock';
import { SpotEngineCapability } from '../domain/spot-engines';
import { quotedSeconds } from '../domain/spot-planner';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { recordSpotAdminAlertOnce } from './spot-admin-alert';
import { downloadClip } from './spot-clip-download';
import {
  assertNoLostFalSubmit,
  clipAssetRow,
  idempotencyKeyFor,
  setSubmitted,
  submitFailureSettle,
} from './spot-clip-asset';
import { composedMockInputOf } from '../domain/spot-composed-mock-input';
import { mockClipBuffer } from './spot-clip-mock';
import { SpotIngestService } from './spot-ingest.service';
import { spotFailureFrom } from './spot-failure';
import { SpotExecutionService } from './spot-execution.service';
import { SpotLedgerService } from './spot-ledger.service';

/** Tudo que o trabalho de UM candidato precisa; montado pela rodada. */
export interface ClipContext {
  spot: McSpot;
  version: McSpotVersion;
  compiled: SpotCompiled;
  document: SpotDocument;
  candidate: McSpotCandidate;
  execution: McSpotExecution;
  provider: SpotClipProvider;
  engine: SpotEngineCapability;
  requestAudioMs: number;
  /** Só no modo "Compor a peça" (change 61): a cor-chave do fundo do clipe. Ausente nos modos atuais. */
  composed?: SpotClipComposed;
}

export interface ClipSubmission {
  uploads: SpotClipUploads;
  prompt: string | null;
  aspectRatio: string | null;
}

const isMock = () => (process.env.MC_PIPELINE_PROVIDER || 'mock') === 'mock';

/**
 * Um candidato do spot: submit (pré-cheque de saldo, ledger por chamada, `Idempotency-Key`),
 * poll, fetch com custo real e gravação do clipe (`spot_clip`). Nada fica pela metade: o candidato
 * só vira `ready` com o arquivo gravado; custo pago e falho continua no ledger.
 */
@Injectable()
export class SpotClipCandidateService {
  private readonly logger = new Logger(SpotClipCandidateService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ledger: SpotLedgerService,
    private readonly executions: SpotExecutionService,
    private readonly storage: McStorageService,
    private readonly ffmpeg: FfmpegRunner,
    private readonly commercials: CommercialsService,
    private readonly transitions: TaskTransitionService,
    private readonly ingestor: SpotIngestService,
  ) {}

  /** Linha do ledger da chamada (aberta no submit, mesma chave em reentrega e no poll). */
  private async openCall(ctx: ClipContext): Promise<string> {
    const { engine, candidate, execution } = ctx;
    const estimatedUsd = engine.usdPerS * quotedSeconds(engine, ctx.requestAudioMs);
    return this.ledger.recordPaidCall({
      userId: ctx.spot.userId,
      kind: 'clip',
      provider: engine.provider,
      model: candidate.engineModel,
      attempt: execution.attempt,
      estimatedUsd,
      meta: { round: candidate.round, idx: candidate.idx, variant: candidate.variant },
      links: {
        spotId: ctx.spot.id,
        versionId: ctx.version.id,
        candidateId: candidate.id,
        executionId: execution.id,
        quoteId: (execution.meta as { quoteId?: string } | null)?.quoteId ?? null,
      },
    });
  }

  /** Pré-cheque de saldo (Hedra): saldo menor que o custo estimado recusa ANTES de sair (custo 0). */
  private async precheckBalance(ctx: ClipContext, callId: string): Promise<void> {
    if (!parseSpotConfig().balancePrecheck) return;
    const balance = await ctx.provider.balanceUsd();
    const needed = ctx.engine.usdPerS * quotedSeconds(ctx.engine, ctx.requestAudioMs);
    if (balance == null || balance >= needed) return;
    const err = new TerminalProviderError(
      'Saldo do estúdio menor que o custo',
      PROVIDER_QUOTA_CODE,
    );
    await this.ledger.settlePaidCall(callId, failureSettle(err));
    throw err;
  }

  /**
   * Submete UM candidato. Hedra: o reenvio leva o mesmo corpo e a mesma `Idempotency-Key`. fal: sem
   * idempotência, então submit que pode ter saído e não gravou o id falha como
   * `provider_response_lost`, nunca reenvia uma chamada paga.
   */
  async submit(ctx: ClipContext, input: ClipSubmission): Promise<void> {
    const { candidate, execution } = ctx;
    assertNoLostFalSubmit(execution, ctx.engine.provider);
    const callId = await this.openCall(ctx);
    await this.precheckBalance(ctx, callId);
    // a marca vive TAMBÉM em memória: quem grava `submitFailures` depois (onSubmitError) parte deste
    // objeto, e sem isto a marca sumiria do banco e o fal receberia um 2º POST pago (R30)
    await setSubmitted(this.executions, ctx, true);
    try {
      const handle = await ctx.provider.submit({
        idempotencyKey: idempotencyKeyFor(execution),
        uploads: input.uploads,
        prompt: input.prompt,
        aspectRatio: input.aspectRatio,
        resolution: candidate.resolution,
        seed: candidate.seed,
      });
      await this.ledger.attachRequestId(callId, handle.requestId);
      await this.dataSource
        .getRepository(McSpotCandidate)
        .update(
          { id: candidate.id },
          { status: 'generating', providerRequestId: handle.requestId, promptText: input.prompt },
        );
      await this.executions.patch(execution.id, {
        status: 'provider_wait',
        providerRequestId: handle.requestId,
      });
      candidate.providerRequestId = handle.requestId;
    } catch (err) {
      if (err instanceof TerminalProviderError) {
        await this.ledger.settlePaidCall(callId, submitFailureSettle(err));
      }
      throw err;
    }
  }

  /** Um passo do poll: `in_progress` (volte depois), `ready` ou `failed` (já gravados). */
  async poll(ctx: ClipContext): Promise<'in_progress' | 'ready' | 'failed'> {
    const handle = { requestId: ctx.candidate.providerRequestId as string };
    try {
      const state = await ctx.provider.status(handle);
      if (state === 'in_progress')
        return (await this.timedOut(ctx, handle)) ? 'failed' : 'in_progress';
      const result = await ctx.provider.result(handle);
      await this.settleOk(ctx, result);
      await this.store(ctx, result);
      return 'ready';
    } catch (err) {
      if (!(err instanceof TerminalProviderError)) throw err;
      await this.settleFailure(ctx, err);
      await this.failCandidate(ctx, err);
      return 'failed';
    }
  }

  private async timedOut(ctx: ClipContext, handle: { requestId: string }): Promise<boolean> {
    const started = ctx.execution.startedAt?.getTime() ?? Date.now();
    if (Date.now() - started <= MC_POLL_TIMEOUT_MS) return false;
    await ctx.provider.cancel(handle).catch(() => false);
    const err = new TerminalProviderError('Prazo do estúdio esgotado', 'provider_timeout');
    await this.settleFailure(ctx, err);
    await this.failCandidate(ctx, err);
    return true;
  }

  private async callId(ctx: ClipContext): Promise<string | null> {
    return this.ledger.callIdFor(ctx.execution.id, 'clip', ctx.execution.attempt);
  }

  /** Custo real/estimado no fetch (Hedra: `cost`; fal: unidades × tarifa, `estimate`). Antes do download. */
  private async settleOk(ctx: ClipContext, result: SpotClipResult): Promise<void> {
    const id = await this.callId(ctx);
    if (!id) return;
    await this.ledger.settlePaidCall(id, {
      result: 'ok',
      actualUsd: result.costUsd,
      costSource: result.costSource,
      billableUnits: result.billableUnits,
      billedSeconds: result.durationMs == null ? null : result.durationMs / 1000,
    });
  }

  /** Falha DEPOIS de cobrada mantém o custo: job falho da Hedra leva o `cost` do job. */
  private async settleFailure(ctx: ClipContext, err: TerminalProviderError): Promise<void> {
    const id = await this.callId(ctx);
    if (!id) return;
    const cost = err instanceof SpotClipFailedError ? err.costUsd : null;
    await this.ledger.settlePaidCall(id, {
      ...failureSettle(err),
      actualUsd: cost,
      costSource: cost == null ? 'tariff' : 'provider_reported',
    });
  }

  /**
   * Baixa (allowlist) ou fabrica (mock), faz o ingest (corte ao áudio, medida real, janela,
   * enquadramento, inspeção) e grava o asset `spot_clip` + candidato `ready` numa transação.
   */
  private async store(ctx: ClipContext, result: SpotClipResult): Promise<void> {
    const { spot, version, candidate } = ctx;
    const raw = isMock()
      ? await mockClipBuffer(
          this.ffmpeg,
          ctx.compiled.totalMs,
          spotEngineMockScenario(),
          composedMockInputOf(ctx.document, ctx.composed, ctx.engine.aspectRatios),
        )
      : await downloadClip(result.videoUrl, parseSpotConfig().downloadHosts);
    const ingested = await this.ingestor.ingest(ctx, raw);
    const measured = ingested.measured as { widthPx: number; heightPx: number; durationMs: number };
    const relDir = this.storage.spotRelDir(spot.userId, spot.id, version.version);
    const fileUrl = await this.storage.saveFile(
      relDir,
      `clip-r${candidate.round}-${candidate.idx}-${Date.now()}.${ingested.extension}`,
      ingested.file,
    );
    await this.dataSource.transaction(async (manager) => {
      const asset = await manager.save(
        manager.create(
          AnimationAsset,
          clipAssetRow({
            spot,
            version,
            candidate,
            fileUrl,
            file: ingested.file,
            measured,
            mimeType: ingested.mimeType,
          }),
        ),
      );
      await manager.update(
        McSpotCandidate,
        { id: candidate.id },
        {
          status: 'ready',
          assetId: asset.id,
          measured: { ...ingested.measured },
          framing: { ...ingested.framing },
          inspection: { ...ingested.inspection },
        },
      );
    });
    await this.executions.finish(ctx.execution.id, 'succeeded', { resultAssetId: null });
  }

  /** Candidato `failed` com o texto do catálogo; falta de saldo/chave gera UM admin_alert por spot. */
  async failCandidate(ctx: ClipContext, err: unknown): Promise<void> {
    const { failure, alert } = spotFailureFrom(err);
    let line: string | null = null;
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        McSpotCandidate,
        { id: ctx.candidate.id },
        { status: 'failed', failure: { ...failure } },
      );
      if (alert) {
        line = await recordSpotAdminAlertOnce(
          manager,
          { commercials: this.commercials, transitions: this.transitions },
          ctx.spot,
          failure,
        );
      }
    });
    await this.executions.finish(ctx.execution.id, 'failed', {
      errorCode: failure.code,
      errorMessage: (err as Error).message,
    });
    if (line) this.logger.error(line);
  }
}
