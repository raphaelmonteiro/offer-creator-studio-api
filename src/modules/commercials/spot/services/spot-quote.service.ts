import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { ProductsService } from '../../../products/products.service';
import { assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { SpotCompiled } from '../domain/spot-compiled';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { composedCeilingBlock } from '../domain/spot-composed-ceiling-block';
import { assertComposedOperationAllowed } from '../domain/spot-composed-operations';
import { composedQuoteUsd } from '../domain/spot-composed-quote-usd';
import { parseOperationParams, SpotOperationParams } from '../domain/spot-operation-params';
import { planComposedOffer } from '../domain/spot-composed-offer-plan';
import { SpotDocument } from '../domain/spot-document';
import {
  assertGenerateAnotherCap,
  assertVersionCostCeiling,
  QuoteEstimate,
  SpotOperation,
} from '../domain/spot-quote';
import { SpotStatus } from '../domain/spot-state-machine';
import { SpotQuoteDto } from '../dto/spot-operation.dto';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { currentVersionOf, findOwnedSpot, initialRegionOf } from './spot-lookup';
import { SpotCharacterCoverageService } from './spot-character-coverage.service';
import { SpotLedgerService } from './spot-ledger.service';
import { estimateComposedOffer } from './spot-composed-offer-estimate';
import { findComposedUpload } from './spot-composed-upload-lookup';
import { catalogLookup, estimateOperation } from './spot-quote-estimate';

/** Estados da versão base em que cada operação pode ser cotada (design 7.5). */
const BASE_STATUSES: Record<SpotOperation, readonly SpotStatus[]> = {
  produce: ['compiled'],
  generate_another: ['in_review', 'rejected', 'finalized'],
  update_offer: ['finalized'],
  edit_script: ['finalized'],
  set_region: ['finalized'],
  set_preset: ['finalized'],
};

export interface SpotQuoteView {
  quoteId: string;
  operation: SpotOperation;
  credits: number;
  etaSeconds: number;
  expiresAt: string;
  expectedRevision: number;
  breakdown: QuoteEstimate['breakdown'];
  blocked: QuoteEstimate['blocked'];
  /** Só no spot composto (change 62, D-17): o valor da cotação e a estimativa guardada no spot, em US$. */
  estimateUsd?: number;
  composedEstimateUsd?: number;
}

/** Estado da versão base: 422 `SPOT_NOT_COMPILED` antes do `prepare`; fora do permitido, 409. */
export function assertBaseState(operation: SpotOperation, status: string): void {
  const allowed = BASE_STATUSES[operation];
  if (allowed.includes(status as SpotStatus)) return;
  if (operation === 'produce' && (status === 'draft' || status === 'compiling')) {
    throw new SpotRuleError(
      'SPOT_NOT_COMPILED',
      'Prepare o roteiro antes de pedir a produção do vídeo.',
      { next: 'prepare' },
    );
  }
  throw new ConflictException({
    code: 'SPOT_INVALID_STATE',
    message: 'Este vídeo não está num estado que permita esta ação.',
    details: { status, allowed },
  });
}

/** `SpotQuoteView` (seção 7.2): créditos e tempo, nunca US$. */
export function quoteView(quote: McSpotQuote): SpotQuoteView {
  return {
    quoteId: quote.id,
    operation: quote.operation as SpotOperation,
    credits: quote.credits,
    etaSeconds: quote.etaSeconds,
    expiresAt: quote.expiresAt.toISOString(),
    expectedRevision: quote.expectedRevision,
    breakdown: (quote.params as { _breakdown?: QuoteEstimate['breakdown'] })._breakdown ?? [],
    blocked: quote.blocked,
  };
}

/**
 * Cotação (design 7.3 rota 10 e seção 11): aritmética sobre a duração MEDIDA do roteiro, sem
 * chamar fornecedor. Duração fora da faixa = 422; teto do tier = 200 com `blocked`; 3º "gerar
 * outro" e rede de segurança em US$ da versão = 422. Só grava a linha de cotação.
 */
@Injectable()
export class SpotQuoteService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly products: ProductsService,
    private readonly ledger: SpotLedgerService,
    private readonly coverage: SpotCharacterCoverageService,
  ) {}

  async quote(userId: string, spotId: string, dto: SpotQuoteDto): Promise<SpotQuoteView> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    try {
      assertBaseState(dto.operation, version.status);
      const params = parseOperationParams(dto.operation, dto.params);
      const estimate = await this.estimate(spot, version, params);
      const view = quoteView(await this.persist({ spot, version, dto, estimate }));
      return {
        ...view,
        ...composedQuoteUsd({
          document: migrateSpotDocument(version.document),
          operation: dto.operation,
          quoteUsd: estimate.estimatedUsd,
          totalMs: (version.compiled as unknown as SpotCompiled).totalMs,
        }),
      };
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }

  private async estimate(
    spot: McSpot,
    version: McSpotVersion,
    params: ReturnType<typeof parseOperationParams>,
  ): Promise<QuoteEstimate> {
    const document = migrateSpotDocument(version.document);
    assertComposedOperationAllowed(document, params);
    const compiled = version.compiled as unknown as SpotCompiled | null;
    if (!compiled) throw new SpotRuleError('SPOT_NOT_COMPILED', 'Prepare o roteiro primeiro.');
    if (params.operation === 'generate_another') assertGenerateAnotherCap(version.rounds);
    await this.coverage.assertSpotUncovered(spot.userId, document);
    const estimate = await this.estimateOf(spot, version, { document, compiled, params });
    if (estimate.roundUsd > 0) {
      assertVersionCostCeiling({
        tier: spot.tier,
        spentUsd: await this.ledger.versionSpentUsd(version.id),
        roundUsd: estimate.roundUsd,
      });
    }
    return { ...estimate, blocked: composedCeilingBlock(document, estimate.blocked) };
  }

  /** O custo da operação; o `update_offer` do spot composto vem da arte recapturada, o resto da cotação de hoje. */
  private async estimateOf(
    spot: McSpot,
    version: McSpotVersion,
    ctx: { document: SpotDocument; compiled: SpotCompiled; params: SpotOperationParams },
  ): Promise<QuoteEstimate> {
    const { document, compiled, params } = ctx;
    if (document.art.kind === 'composed' && params.operation === 'update_offer') {
      const upload = await findComposedUpload(
        this.dataSource,
        spot.userId,
        spot.id,
        params.composedArtUploadId,
      );
      const plan = planComposedOffer(document, upload, params.offerBeatId);
      return estimateComposedOffer({ document, compiled, plan });
    }
    return estimateOperation({
      document,
      initialRegion:
        params.operation === 'set_region'
          ? await initialRegionOf(this.dataSource, version, document.region)
          : undefined,
      compiled,
      params,
      products: catalogLookup(this.products),
    });
  }

  private persist(args: {
    spot: McSpot;
    version: McSpotVersion;
    dto: SpotQuoteDto;
    estimate: QuoteEstimate;
  }): Promise<McSpotQuote> {
    const { spot, version, dto, estimate } = args;
    const params = { ...(dto.params ?? {}) };
    const repo = this.dataSource.getRepository(McSpotQuote);
    return repo.save(
      repo.create({
        spotId: spot.id,
        userId: spot.userId,
        baseVersionId: version.id,
        operation: dto.operation,
        // o detalhamento por linha viaja em `params` (sem coluna própria): é só exibição
        params: { ...params, _breakdown: estimate.breakdown } as Record<string, unknown>,
        paramsHash: createHash('sha256').update(JSON.stringify(params)).digest('hex'),
        expectedRevision: spot.revision,
        credits: estimate.credits,
        estimatedUsd: estimate.estimatedUsd,
        etaSeconds: estimate.etaSeconds,
        blocked: estimate.blocked,
        expiresAt: new Date(Date.now() + parseSpotConfig().quoteTtlS * 1000),
      }),
    );
  }
}
