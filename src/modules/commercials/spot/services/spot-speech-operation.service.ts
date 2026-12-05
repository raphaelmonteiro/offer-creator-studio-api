import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { ProductsService } from '../../../products/products.service';
import { mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotBeat, SpotDocument } from '../domain/spot-document';
import { assertOfferEditable } from '../domain/spot-composed-art-locked';
import { parseOperationParams } from '../domain/spot-operation-params';
import { editScriptInDocument, updateOfferInDocument } from '../domain/spot-operations';
import { descriptorFromDocument } from '../domain/spot-piece-regenerate';
import { roundCost } from '../domain/spot-quote';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotPieceArtService } from './spot-piece-art.service';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { OperationContext } from './spot-operations.service';
import { claimQuote } from './spot-quote-claim';
import { catalogLookup, offerIdentityChanged, replacementOffer } from './spot-quote-estimate';
import { SpotStateService } from './spot-state.service';
import { spawnNextVersion } from './spot-version-spawn';

/**
 * `update_offer` e `edit_script` (design 11.2, P-54): confirmar cria a versão N+1 já em
 * `compiling` (TTS do beat que mudou + conferência por STT, o resto vem do cache por hash) e a
 * produção do clipe novo segue sozinha depois do compilador (`SpotAutoProduceService`), sem outra
 * confirmação: a cotação já incluía o clipe (cobrado = cotado, créditos gravados na versão).
 * A oferta é relida do catálogo na hora de confirmar; nada muda antes disso.
 */
@Injectable()
export class SpotSpeechOperationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
    private readonly products: ProductsService,
    private readonly providers: SpotClipProviderResolver,
    private readonly pieces: SpotPieceArtService,
  ) {}

  /** `false` = outra confirmação da mesma cotação venceu (o chamador devolve o replay). */
  async confirm(ctx: OperationContext): Promise<boolean> {
    return this.confirmDocument(ctx, await this.nextDocument(ctx));
  }

  /**
   * Cria a versão N+1 com o `document` já montado. `afterClaim` roda na mesma transação, logo depois de a cotação ser
   * consumida: o spot composto grava ali o uso único da arte recapturada (se lança, a transação inteira desfaz).
   */
  async confirmDocument(
    ctx: OperationContext,
    document: SpotDocument,
    afterClaim?: (manager: EntityManager) => Promise<void>,
  ): Promise<boolean> {
    const compiled = ctx.version.compiled as unknown as SpotCompiled;
    this.providers.resolve(roundCost({ document, audioMs: compiled.totalMs }).plan.engine.key);
    return this.dataSource.transaction((manager) => this.apply(manager, ctx, document, afterClaim));
  }

  private async nextDocument(ctx: OperationContext): Promise<SpotDocument> {
    const { document, quote } = ctx;
    if (quote.operation === 'edit_script') {
      const params = parseOperationParams('edit_script', quote.params);
      return params.operation === 'edit_script' ? editScriptInDocument(document, params) : document;
    }
    const params = parseOperationParams('update_offer', quote.params);
    if (params.operation !== 'update_offer') return document;
    assertOfferEditable(document);
    const { old, next } = await replacementOffer(
      {
        document,
        compiled: ctx.version.compiled as unknown as SpotCompiled,
        params,
        products: catalogLookup(this.products),
      },
      params,
    );
    if (document.art.kind === 'generated') return this.regenerateArt(ctx, document, next);
    return updateOfferInDocument(document, {
      offerBeatId: old.id,
      next,
      productChanged: offerIdentityChanged(old, next),
    });
  }

  /**
   * Peça montada: a arte é REGERADA por código com o mesmo layout e os dados novos (cobertura e
   * janela não mudam); o render roda aqui, antes da transação, e a versão anterior segue no PNG
   * antigo. Falha de render/foto = 422 e nada é criado nem cobrado.
   */
  private async regenerateArt(
    ctx: OperationContext,
    document: SpotDocument,
    next: SpotBeat,
  ): Promise<SpotDocument> {
    const beats = document.beats.map((beat) => (beat.id === next.id ? next : beat));
    const draft: SpotDocument = { ...document, beats };
    const asset = await this.pieces.regenerate(ctx.spot.userId, descriptorFromDocument(draft));
    return { ...draft, art: { ...draft.art, assetId: asset.assetId, hash: asset.contentHash } };
  }

  private async apply(
    manager: EntityManager,
    ctx: OperationContext,
    document: SpotDocument,
    afterClaim?: (manager: EntityManager) => Promise<void>,
  ): Promise<boolean> {
    const versionId = randomUUID();
    if (!(await claimQuote(manager, ctx.quote.id, versionId))) return false;
    await afterClaim?.(manager);
    const next = await spawnNextVersion(manager, {
      spot: ctx.spot,
      base: ctx.version,
      origin: ctx.quote.operation as McSpotVersion['origin'],
      document,
      status: 'draft',
      expectedRevision: ctx.dto.expectedRevision,
      credits: ctx.quote.credits,
      versionId,
    });
    await this.state.move(manager, {
      spotId: ctx.spot.id,
      versionId: next.id,
      from: 'draft',
      to: 'compiling',
    });
    await this.queue.publish(
      QUEUES.MC_SPOT,
      { kind: 'compile', spotId: ctx.spot.id, versionId: next.id },
      {
        manager,
        expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
        singletonKey: `spot-compile:${next.id}:${ctx.spot.revision}`,
      },
    );
    return true;
  }
}
