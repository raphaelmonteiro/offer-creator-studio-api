import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import {
  SceneImageProvider,
  SceneProviderError,
} from '../../../template-scenes/providers/scene-image-provider';
import { backgroundImageSettings } from '../domain/spot-background-image-settings';
import { buildBackgroundEditPrompt, buildBackgroundPrompt } from '../domain/spot-background-prompt';
import { backgroundRequestSize } from '../domain/spot-background-request-size';
import type { SpotBackgroundFailureCode } from '../domain/spot-background-status';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import {
  fitBackgroundImage,
  makeBackgroundThumb,
  toBackgroundRequestSize,
} from '../services/spot-background-image-fit';
import { SPOT_BACKGROUND_IMAGE_PROVIDER } from '../services/spot-background-image-provider';
import { SpotBackgroundFilesService } from '../services/spot-background-files.service';
import { SpotBackgroundLedgerService } from '../services/spot-background-ledger.service';

/** A chamada paga já registrada: a linha do ledger e o custo estimado dela. */
interface PaidCall {
  callId: string;
  estimatedUsd: number;
  model: string;
}

/**
 * Consumer da fila `mc.spot_background` (change 58, D-8): gera UM fundo por IA. O pedido só sai do `POST` depois do
 * commit, com `retryLimit: 0`; aqui a marca `paidCallStartedAt` é gravada ANTES da chamada paga, e um job repetido que
 * a encontra marca `PROVIDER_RESPONSE_LOST` sem chamar o provedor de novo. Toda gravação de estado é `WHERE status =
 * 'generating'`: a geração expirada ou apagada (rascunho apagado) não recebe a resposta que chega depois, e o arquivo
 * não é gravado; o custo da chamada fica sempre no ledger.
 */
@Injectable()
export class SpotBackgroundProcessor {
  private readonly logger = new Logger(SpotBackgroundProcessor.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(SPOT_BACKGROUND_IMAGE_PROVIDER) private readonly provider: SceneImageProvider,
    private readonly ledger: SpotBackgroundLedgerService,
    private readonly files: SpotBackgroundFilesService,
  ) {}

  async process(job: { backgroundId: string }): Promise<void> {
    const row = await this.rows().findOneBy({ id: job.backgroundId });
    if (!row || row.status !== 'generating') return;
    if (row.paidCallStartedAt) return this.responseLost(row);
    const base = await this.baseImage(row);
    if (base === null) return this.fail(row.id, 'PROVIDER_ERROR', 0);
    const call = await this.startPaidCall(row);
    if (!call) return;
    const generated = await this.generate(row, call, base);
    if (generated) await this.finish(row, call, generated);
  }

  private rows(): Repository<McSpotComposeBackground> {
    return this.dataSource.getRepository(McSpotComposeBackground);
  }

  /** Grava a marca da chamada paga (CAS) e abre a linha do ledger; `null` quando outro job já a tem ou a geração fechou. */
  private async startPaidCall(row: McSpotComposeBackground): Promise<PaidCall | null> {
    const { model } = backgroundImageSettings();
    const estimatedUsd =
      this.provider.name === 'mock' ? 0 : parseSpotConfig().backgroundEstimateUsd;
    const claimed = await this.rows().update(
      { id: row.id, status: 'generating', paidCallStartedAt: IsNull() },
      { paidCallStartedAt: new Date(), provider: this.provider.name, model, estimatedUsd },
    );
    if (!claimed.affected) return null;
    try {
      const callId = await this.ledger.open({
        row,
        provider: this.provider.name,
        model,
        estimatedUsd,
      });
      await this.rows().update({ id: row.id }, { ledgerCallId: callId });
      return { callId, estimatedUsd, model };
    } catch (err) {
      this.logger.error(
        `Fundo ${row.id}: ledger não abriu, o provedor não foi chamado (${(err as Error).message})`,
      );
      await this.fail(row.id, 'PROVIDER_ERROR');
      return null;
    }
  }

  /**
   * A imagem que um ajuste parte, lida antes de qualquer gasto: `undefined` no fundo do zero e `null` quando o ajuste não
   * acha o fundo de origem ou o arquivo dele.
   */
  private async baseImage(row: McSpotComposeBackground): Promise<Buffer | null | undefined> {
    if (!row.parentId) return undefined;
    try {
      const parent = await this.rows().findOneBy({ id: row.parentId });
      const file = await this.files.read(parent?.imageUrl ?? '');
      return await toBackgroundRequestSize(file, backgroundRequestSize(row.format));
    } catch (err) {
      this.logger.error(`Fundo ${row.id}: imagem de origem não lida (${(err as Error).message})`);
      return null;
    }
  }

  private callProvider(row: McSpotComposeBackground, call: PaidCall, base: Buffer | undefined) {
    const input = {
      model: call.model,
      size: backgroundRequestSize(row.format),
      quality: backgroundImageSettings().quality,
      correlationId: row.id,
    };
    if (!base) return this.provider.generate({ ...input, prompt: buildBackgroundPrompt(row) });
    return this.provider.edit({ ...input, prompt: buildBackgroundEditPrompt(row), image: base });
  }

  /** A chamada ao provedor; a falha fecha o ledger e a geração e devolve `null`. */
  private async generate(row: McSpotComposeBackground, call: PaidCall, base: Buffer | undefined) {
    try {
      return await this.callProvider(row, call, base);
    } catch (err) {
      const known = err instanceof SceneProviderError;
      const code = known ? err.code : 'PROVIDER_ERROR';
      const actualUsd = (known ? err.costUsd : null) ?? call.estimatedUsd;
      this.logger.warn(`Fundo ${row.id} falhou (${code}): ${(err as Error).message}`);
      await this.ledger.settleFailed(call.callId, { code, actualUsd });
      await this.fail(row.id, code, actualUsd);
      return null;
    }
  }

  /** O custo vai ao ledger primeiro (a chamada foi cobrada); depois, só uma geração ainda `generating` ganha o arquivo. */
  private async finish(
    row: McSpotComposeBackground,
    call: PaidCall,
    generated: { buffer: Buffer; costUsd: number | null; requestId: string | null },
  ): Promise<void> {
    const actualUsd = generated.costUsd ?? call.estimatedUsd;
    await this.ledger.settleOk(call.callId, { actualUsd, requestId: generated.requestId });
    if (!(await this.rows().existsBy({ id: row.id, status: 'generating' }))) {
      this.logger.warn(
        `Fundo ${row.id}: resposta chegou depois de a geração fechar; imagem descartada`,
      );
      return;
    }
    try {
      await this.store(row, generated.buffer, actualUsd);
    } catch (err) {
      this.logger.error(`Fundo ${row.id}: arquivo não gravado (${(err as Error).message})`);
      await this.fail(row.id, 'PROVIDER_ERROR', actualUsd);
    }
  }

  /** Ajusta, grava os dois arquivos e fecha a geração como `ready`; quem perdeu a corrida apaga o que gravou. */
  private async store(
    row: McSpotComposeBackground,
    image: Buffer,
    actualUsd: number,
  ): Promise<void> {
    const fitted = await fitBackgroundImage(image, row.format);
    const thumb = await makeBackgroundThumb(fitted.buffer);
    const urls = await this.files.save(row.draftId, row.id, { image: fitted.buffer, thumb });
    const won = await this.rows().update(
      { id: row.id, status: 'generating' },
      {
        status: 'ready',
        ...urls,
        width: fitted.width,
        height: fitted.height,
        actualUsd,
        finishedAt: new Date(),
      },
    );
    if (!won.affected) await this.files.remove([urls.imageUrl, urls.thumbUrl]);
  }

  /** Job repetido com a marca: a chamada pode ter saído e ter sido cobrada, então não repete e fecha como cobrada. */
  private async responseLost(row: McSpotComposeBackground): Promise<void> {
    const { model } = backgroundImageSettings();
    const callId =
      row.ledgerCallId ??
      (await this.ledger.open({
        row,
        provider: row.provider ?? this.provider.name,
        model: row.model ?? model,
        estimatedUsd: row.estimatedUsd,
      }));
    await this.ledger.settleFailed(callId, {
      code: 'PROVIDER_RESPONSE_LOST',
      actualUsd: row.estimatedUsd,
    });
    await this.fail(row.id, 'PROVIDER_RESPONSE_LOST', row.estimatedUsd);
  }

  /** Fecha só a geração que ainda está `generating`. */
  private async fail(
    id: string,
    failureCode: SpotBackgroundFailureCode,
    actualUsd?: number,
  ): Promise<void> {
    await this.rows().update(
      { id, status: 'generating' },
      {
        status: 'failed',
        failureCode,
        finishedAt: new Date(),
        ...(actualUsd === undefined ? {} : { actualUsd }),
      },
    );
  }
}
