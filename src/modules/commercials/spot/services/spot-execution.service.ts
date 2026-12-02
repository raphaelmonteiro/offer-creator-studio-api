import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import {
  McSpotExecution,
  SpotExecutionKind,
  SpotExecutionStatus,
} from '../entities/mc-spot-execution.entity';

export interface BeginExecution {
  spotId: string;
  versionId: string;
  kind: SpotExecutionKind;
  beatId?: string | null;
  inputHash: string;
  round?: number | null;
  candidateId?: string | null;
  meta?: Record<string, unknown> | null;
  /** Nova execução mesmo que haja uma concluída com a mesma entrada (regerar a fala). */
  fresh?: boolean;
}

/**
 * O "step" assíncrono do spot (design 4.2): idempotência e retomada. Reentrega do job com a mesma
 * entrada reaproveita a execução concluída (sem nova chamada); `fresh` abre uma nova (regerar).
 */
@Injectable()
export class SpotExecutionService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `done` = já concluída com sucesso para esta entrada (o chamador reaproveita o resultado). */
  async begin(args: BeginExecution): Promise<{ execution: McSpotExecution; done: boolean }> {
    const repo = this.dataSource.getRepository(McSpotExecution);
    const scope = {
      versionId: args.versionId,
      kind: args.kind,
      beatId: args.beatId ?? IsNull(),
    };
    const previous = await repo.find({ where: scope, order: { queuedAt: 'DESC' } });
    const same = previous.find((row) => row.inputHash === args.inputHash);
    if (same && !args.fresh) {
      if (same.status === 'succeeded' || same.status === 'skipped_cached') {
        return { execution: same, done: true };
      }
      // reentrega de um job que caiu no meio (`running`) mantém a tentativa; falha anterior abre a próxima
      same.attempt = same.status === 'failed' ? same.attempt + 1 : same.attempt;
      same.status = 'running';
      same.startedAt = new Date();
      return { execution: await repo.save(same), done: false };
    }
    const created = await repo.save(
      repo.create({
        spotId: args.spotId,
        versionId: args.versionId,
        kind: args.kind,
        beatId: args.beatId ?? null,
        round: args.round ?? null,
        candidateId: args.candidateId ?? null,
        meta: args.meta ?? null,
        inputHash: args.inputHash,
        status: 'running',
        attempt: previous.length + 1,
        startedAt: new Date(),
      }),
    );
    return { execution: created, done: false };
  }

  async finish(
    id: string,
    status: SpotExecutionStatus,
    patch: {
      resultAssetId?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    } = {},
  ): Promise<void> {
    await this.dataSource.getRepository(McSpotExecution).update(
      { id },
      {
        status,
        finishedAt: new Date(),
        resultAssetId: patch.resultAssetId ?? null,
        errorCode: patch.errorCode ?? null,
        errorMessage: patch.errorMessage ? patch.errorMessage.slice(0, 500) : null,
      },
    );
  }

  /** Execução já aberta (por exemplo, criada no `confirm`) → marca `running`; senão `null`. */
  async resume(id: string): Promise<McSpotExecution | null> {
    const repo = this.dataSource.getRepository(McSpotExecution);
    const row = await repo.findOneBy({ id });
    if (!row) return null;
    row.status = row.status === 'queued' ? 'running' : row.status;
    row.startedAt = row.startedAt ?? new Date();
    return repo.save(row);
  }

  /** Grava o que a reentrega precisa reaproveitar (URLs de upload, id do job, estado). */
  async patch(
    id: string,
    patch: {
      status?: SpotExecutionStatus;
      meta?: Record<string, unknown>;
      providerRequestId?: string | null;
    },
  ): Promise<void> {
    await this.dataSource.getRepository(McSpotExecution).update({ id }, patch as never);
  }

  /** Quantas vezes a fala deste texto foi gerada para o beat na versão (a 1ª + as regerações). */
  countSpeechRuns(versionId: string, beatId: string, inputHash: string): Promise<number> {
    return this.dataSource
      .getRepository(McSpotExecution)
      .countBy({ versionId, kind: 'tts', beatId, inputHash });
  }
}
