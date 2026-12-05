import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import { composeErrorToHttp } from '../domain/spot-compose-errors';
import type { SpotComposeVideoRequest } from '../domain/spot-compose-video-body';
import { composeDescriptorChanged } from '../domain/spot-compose-video-errors';
import { assertNoBlockingIssues, assertUnderCeiling } from '../domain/spot-compose-video-gate';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { spotComposeDraftNotFound, SpotComposeDraftService } from './spot-compose-draft.service';
import { composeAssessmentView } from './spot-compose-draft-view';
import { SpotComposeVideoChecks } from './spot-compose-video-checks';
import { SpotComposeVideoWriter, SpotComposeWritten } from './spot-compose-video-writer';
import { revisionConflict } from './spot-revision-conflict';

/** O que a rota responde: o vídeo do rascunho e se este pedido foi a repetição de uma criação que já tinha acontecido. */
export interface SpotComposeVideoResult {
  spotId: string;
  replayed: boolean;
}

interface CreateContext {
  userId: string;
  draftId: string;
  request: SpotComposeVideoRequest;
  config: SpotComposedConfig;
  written: SpotComposeWritten;
}

/**
 * `POST /commercials/spots/compose/drafts/:id/video` (change 62, D-15 e D-16). O rascunho fica travado
 * (`SELECT … FOR UPDATE`) do começo ao fim: dois pedidos ao mesmo tempo se enfileiram na trava e o segundo acha o
 * `spotId` já gravado (200, `replayed`). Nesta ordem, e antes de gravar ou chamar qualquer provedor: repetição,
 * revisão (409), hash do descritor, pendências recalculadas, render, arte (400 e 422), ficha, qualidade, recorte,
 * cobertura pela silhueta e teto. Só então grava os arquivos e, numa transação só, as linhas da arte, o spot, a
 * versão 1, o evento e o `spotId` do rascunho. Nunca chama o motor: a produção segue pelo `prepare`, a cotação e o
 * `confirm` de hoje.
 */
@Injectable()
export class SpotComposeVideoService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly drafts: SpotComposeDraftService,
    private readonly checks: SpotComposeVideoChecks,
    private readonly writer: SpotComposeVideoWriter,
  ) {}

  async create(
    userId: string,
    draftId: string,
    request: SpotComposeVideoRequest,
    config: SpotComposedConfig,
  ): Promise<SpotComposeVideoResult> {
    const written: SpotComposeWritten = { stored: null };
    try {
      return await this.dataSource.transaction((manager) =>
        this.createLocked(manager, { userId, draftId, request, config, written }),
      );
    } catch (err) {
      await this.writer.discard(written);
      throw composeErrorToHttp(err);
    }
  }

  private async createLocked(
    manager: EntityManager,
    ctx: CreateContext,
  ): Promise<SpotComposeVideoResult> {
    const { request, config } = ctx;
    const draft = await this.lock(manager, ctx.userId, ctx.draftId);
    if (draft.spotId) return { spotId: draft.spotId, replayed: true };
    if (draft.revision !== request.expectedRevision) throw revisionConflict(draft.revision);
    if (composeDescriptorHash(draft.document) !== request.descriptorHash) {
      throw composeDescriptorChanged();
    }
    const state = await this.drafts.stateOf(draft, config);
    assertNoBlockingIssues(state.issues);
    await this.checks.renderAndArt(draft, request);
    const character = await this.checks.character(draft, config);
    assertUnderCeiling(state.issues);
    const { video } = composeAssessmentView(
      { ...state, document: draft.document, tier: draft.tier },
      config,
    );
    const estimate = { usd: video.estimateUsd, durationS: video.durationS };
    const spotId = await this.writer.persist(manager, {
      draft,
      character,
      estimate,
      request,
      written: ctx.written,
    });
    return { spotId, replayed: false };
  }

  /** O rascunho do usuário com a linha travada; de outro usuário ou inexistente é 404, sem esperar a trava. */
  private async lock(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<McSpotComposeDraft> {
    const draft = await manager.findOne(McSpotComposeDraft, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!draft) throw spotComposeDraftNotFound();
    return draft;
  }
}
