import { Injectable } from '@nestjs/common';
import { settleQuietly } from '../../services/mc-kit-image-ledger';
import type { SpotBackgroundFailureCode } from '../domain/spot-background-status';
import type { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { SpotLedgerService } from './spot-ledger.service';

/**
 * A linha do ledger do spot (`mc_provider_calls`, `kind 'image'`) de cada tentativa de fundo (D-15): aberta antes da
 * chamada paga, com o id da geração em `executionId` (a reentrega do mesmo job reaproveita a linha, nunca abre outra), e
 * fechada com o custo real ou, quando o provedor não o informou, com o estimado, tratado como cobrado
 * (`costSource: 'estimated_rate'`). O `provider` da linha é `openai` também no mock; o que respondeu vai em `meta`.
 */
@Injectable()
export class SpotBackgroundLedgerService {
  constructor(private readonly ledger: SpotLedgerService) {}

  /** Abre (ou reaproveita) a linha da geração; falha ao abrir propaga: nada é gasto sem registro. */
  open(input: {
    row: McSpotComposeBackground;
    provider: 'mock' | 'openai';
    model: string;
    estimatedUsd: number;
  }): Promise<string> {
    const { row, provider, model, estimatedUsd } = input;
    return this.ledger.recordPaidCall({
      userId: row.userId,
      kind: 'image',
      provider: 'openai',
      model,
      estimatedUsd,
      meta: { draftId: row.draftId, backgroundId: row.id, provider },
      links: { executionId: row.id },
    });
  }

  settleOk(callId: string, input: { actualUsd: number; requestId: string | null }): Promise<void> {
    return settleQuietly(this.ledger, callId, {
      result: 'ok',
      providerRequestId: input.requestId,
      actualUsd: input.actualUsd,
      costSource: 'estimated_rate',
    });
  }

  settleFailed(
    callId: string,
    input: { code: SpotBackgroundFailureCode; actualUsd: number },
  ): Promise<void> {
    return settleQuietly(this.ledger, callId, {
      result: input.code === 'PROVIDER_TIMEOUT' ? 'timed_out' : 'failed',
      failureCode: input.code,
      actualUsd: input.actualUsd,
      costSource: 'estimated_rate',
    });
  }
}
