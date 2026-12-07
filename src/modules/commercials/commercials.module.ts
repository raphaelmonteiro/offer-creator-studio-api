import { Module, OnModuleInit } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../shared/queue/animation-queue.service';
import { ResourceGuardService } from '../../shared/resource-guard/resource-guard.service';
import { SharedModule } from '../../shared/shared.module';
import { AiModule } from '../ai/ai.module';
import { ClientsModule } from '../clients/clients.module';
import { EmailModule } from '../email/email.module';
import { MascotsModule } from '../mascots/mascots.module';
import { CommercialsController } from './commercials.controller';
import { CommercialsInsightsController } from './commercials-insights.controller';
import { CommercialsService } from './commercials.service';
import { mcModelPrices } from './domain/mc-kit-costs';
import { MC_QUEUE_CONCURRENCY, mcTalkEngines, parseMcFormats } from './domain/mc-pipeline.config';
import { assertTalkContinuousEnv } from './domain/mc-talk-continuous.config';
import { McCharacterKit } from './entities/mc-character-kit.entity';
import { McEvent } from './entities/mc-event.entity';
import { McKitCandidate } from './entities/mc-kit-candidate.entity';
import { McProject } from './entities/mc-project.entity';
import { McScene } from './entities/mc-scene.entity';
import { McStep } from './entities/mc-step.entity';
import { McStepType } from './domain/mc-types';
import { McEnabledGuard } from './mc-enabled.guard';
import { McEventsController } from './mc-events.controller';
import { McOfferCarouselController } from './mc-offer-carousel.controller';
import { McAssemblyProcessor } from './processors/mc-assembly.processor';
import { McComposeFfmpegProcessor } from './processors/mc-compose-ffmpeg.processor';
import { McFinalizeProcessor } from './processors/mc-finalize.processor';
import { McRenderRemotionProcessor } from './processors/mc-render-remotion.processor';
import { McRenderStillProcessor } from './processors/mc-render-still.processor';
import { McCarouselRendererService } from './services/mc-carousel-renderer';
import { McStillRendererService } from './services/mc-still-renderer';
import { McOfferCarouselService } from './services/mc-offer-carousel.service';
import { McIngestProcessor } from './processors/mc-ingest.processor';
import { McClipInspectorService } from './services/mc-clip-inspector.service';
import { McKeyframeProcessor } from './processors/mc-keyframe.processor';
import { McKitCandidatesProcessor } from './processors/mc-kit-candidates.processor';
import { McKitProcessor } from './processors/mc-kit.processor';
import { McPollProcessor } from './processors/mc-poll.processor';
import { McSceneComposeProcessor } from './processors/mc-scene-compose.processor';
import { McScriptProcessor } from './processors/mc-script.processor';
import { McTalkingProcessor } from './processors/mc-talking.processor';
import { McTtsProcessor } from './processors/mc-tts.processor';
import { McKitCandidatesService, McKitReferencesJob } from './services/mc-kit-candidates.service';
import { McCutoutQualityService } from './services/mc-cutout-quality.service';
import { McCutoutGuardService } from './services/mc-cutout-guard.service';
import { McKitBodyTileService } from './services/mc-kit-body-tile.service';
import { McKitTileService } from './services/mc-kit-tile.service';
import { McKitViewService } from './services/mc-kit-view.service';
import { McKitsService } from './services/mc-kits.service';
import { McMouthGateService } from './services/mc-mouth-gate.service';
import { McLogoLocatorService } from './services/mc-logo-locator.service';
import { McMaterializerService } from './services/mc-materializer.service';
import { McPipelineService } from './services/mc-pipeline.service';
import { McArtService } from './services/mc-art.service';
import { McFromArtService } from './services/mc-from-art.service';
import { McPiece } from './entities/mc-piece.entity';
import { assertSpotEnv } from './spot/domain/spot-engine-config';
import { CharacterImageService } from './services/character-image.provider';
import { FalFlareCharacterImage } from './services/fal-flare-character-image';
import { GeminiCharacterImage } from './services/gemini-character-image';
import { ProductsModule } from '../products/products.module';
import { SpotController } from './spot/spot.controller';
import { SpotCharacterCutoutController } from './spot/spot-character-cutout.controller';
import { SpotComposeController } from './spot/spot-compose.controller';
import { SpotComposeBackgroundsController } from './spot/spot-compose-backgrounds.controller';
import { SpotComposeVideoController } from './spot/spot-compose-video.controller';
import { SpotComposedArtController } from './spot/spot-composed-art.controller';
import { SpotBackgroundProcessor } from './spot/processors/spot-background.processor';
import { SPOT_COMPOSE_PROVIDERS } from './spot/services/spot-compose.providers';
import { SPOT_COMPOSE_BACKGROUND_PROVIDERS } from './spot/services/spot-compose-background.providers';
import { SPOT_COMPOSE_VIDEO_PROVIDERS } from './spot/services/spot-compose-video.providers';
import { GeneratedArtController } from './spot/generated-art.controller';
import { SpotGalleryItemsService } from './spot/services/spot-gallery-items.service';
import { SpotCreateSourceService } from './spot/services/spot-create-source.service';
import { SpotPieceArtService } from './spot/services/spot-piece-art.service';
import { SpotPieceRenderer } from './spot/services/spot-piece-renderer';
import { SharpSpotPieceRenderer } from './spot/services/spot-piece-sharp.renderer';
import { BibleController } from './spot/bible.controller';
import { SpotBibleService } from './spot/services/spot-bible.service';
import { SpotBibleWardrobeService } from './spot/services/spot-bible-wardrobe.service';
import { SpotBibleMasterViewService } from './spot/services/spot-bible-master-view.service';
import { SpotBibleViewService } from './spot/services/spot-bible-view.service';
import { BibleMasterViewProcessor } from './spot/processors/bible-master-view.processor';
import { SpotService } from './spot/services/spot.service';
import { SpotViewService } from './spot/services/spot-view.service';
import { McCharacterBibleVersion } from './spot/entities/mc-character-bible-version.entity';
import { McProviderCall } from './spot/entities/mc-provider-call.entity';
import { McSpot } from './spot/entities/mc-spot.entity';
import { McSpotCandidate } from './spot/entities/mc-spot-candidate.entity';
import { McSpotExecution } from './spot/entities/mc-spot-execution.entity';
import { McSpotQuote } from './spot/entities/mc-spot-quote.entity';
import { McSpotVersion } from './spot/entities/mc-spot-version.entity';
import { SpotLedgerService } from './spot/services/spot-ledger.service';
import { SpotCompileProcessor } from './spot/processors/spot-compile.processor';
import { SpotCompileJob, SpotCompileService } from './spot/services/spot-compile.service';
import { SpotDraftService } from './spot/services/spot-draft.service';
import { SpotModelFacingService } from './spot/services/spot-model-facing.service';
import { SpotAssemblyService } from './spot/services/spot-assembly.service';
import { SpotFinalizeService } from './spot/services/spot-finalize.service';
import { SpotRendererService } from './spot/services/spot-renderer';
import { SpotExecutionService } from './spot/services/spot-execution.service';
import { SpotPrepareService } from './spot/services/spot-prepare.service';
import { SpotStateService } from './spot/services/spot-state.service';
import { SpotTtsService } from './spot/services/spot-tts.service';
import { SpotHedraAdapter } from './spot/services/spot-hedra.adapter';
import { ElevenLabsSttProvider } from '../../shared/providers/elevenlabs-stt.provider';
import { SpotSpokenCheckService } from './spot/services/spot-spoken-check.service';
import { SpotClipProcessor } from './spot/processors/spot-clip.processor';
import { SpotClipService, SpotClipJob } from './spot/services/spot-clip.service';
import { SpotClipCandidateService } from './spot/services/spot-clip-candidate.service';
import { SpotAssembleProcessor } from './spot/processors/spot-assemble.processor';
import { SpotAssemblyJobService } from './spot/services/spot-assembly-job.service';
import { SpotLifecycleService } from './spot/services/spot-lifecycle.service';
import { SpotRefundService } from './spot/services/spot-refund.service';
import { SpotAutoRetakeService } from './spot/services/spot-auto-retake.service';
import { SpotRoundFinisher } from './spot/services/spot-round-finisher';
import { SpotRoundWatchdog } from './spot/services/spot-round-watchdog';
import { SpotRoundOpener } from './spot/services/spot-round-opener';
import { SpotComposedOfferService } from './spot/services/spot-composed-offer.service';
import { SpotOperationsService } from './spot/services/spot-operations.service';
import { SpotSpeechOperationService } from './spot/services/spot-speech-operation.service';
import { SpotAutoProduceService } from './spot/services/spot-auto-produce.service';
import { SpotReviewService } from './spot/services/spot-review.service';
import { SpotIngestService } from './spot/services/spot-ingest.service';
import { SpotComposedClipService } from './spot/services/spot-composed-clip.service';
import { SpotInspectionService } from './spot/services/spot-inspection.service';
import { SpotClipInputsService } from './spot/services/spot-clip-inputs.service';
import { SpotCoverageDetectService } from './spot/services/spot-coverage-detect.service';
import { SpotTextVisionService } from './spot/services/spot-text-vision.service';
import { SpotQuoteService } from './spot/services/spot-quote.service';
import { SpotConfirmService } from './spot/services/spot-confirm.service';
import { SpotAdminCostsService } from './spot/services/spot-admin-costs.service';
import { SpotClipProviderResolver } from './spot/services/spot-clip-provider.resolver';
import { SpotOmniHumanAdapter } from './spot/services/spot-omnihuman.adapter';
import { McPiecesService } from './services/mc-pieces.service';
import { McFromPieceService } from './services/mc-from-piece.service';
import { McPieceProjectController } from './mc-piece-project.controller';
import { McPieceProjectService } from './services/mc-piece-project.service';
import { McPieceBackgroundService } from './services/mc-piece-background.service';
import { McProjectActionsService } from './services/mc-project-actions.service';
import { McQualityService } from './services/mc-quality.service';
import { McReconcilerService } from './services/mc-reconciler.service';
import { McTranslationService } from './services/mc-translation.service';
import { McVoicesService } from './services/mc-voices.service';
import { McAdminCostsService } from './services/mc-admin-costs.service';
import { McWindowPriceService } from './services/mc-window-price.service';

/**
 * Módulo de Comerciais com Mascote (docs/plano-comerciais-mascote.md §6).
 * Toda a infraestrutura vem do SharedModule (fila, CAS+notify, créditos,
 * assets, providers HTTP, guard) — NUNCA de modules/animations (lint de
 * boundary no .eslintrc.js). MascotsModule é import PERMITIDO: o kit valida
 * ownership/direitos/recorte do mascote via MascotsService (plano §4).
 *
 * O módulo fica SEMPRE registrado no app.module; a feature flag MC_ENABLED
 * age nas rotas (McEnabledGuard → 404) e no registro dos consumers abaixo.
 * Como no AnimationsModule, o processo API não registra consumers — só o
 * worker (WORKER_ONLY=true). O seed do voice_catalog roda no processo API
 * (idempotente: só insere com a tabela vazia; falha não derruba o boot).
 *
 * Filas do pipeline (plano §6.4; concorrências em MC_QUEUE_CONCURRENCY):
 * mc.llm 2 · mc.image 4 (kit + keyframe + vista mestre da Bíblia, despachados pelo payload) ·
 * mc.tts 4 · mc.submit 8 · mc.poll 10 (NUNCA gated — poll parado = pipeline
 * parado) · mc.ingest 2 e mc.ffmpeg 1 com gate do ResourceGuard (jobs
 * pesados de disco/CPU respeitam o admission control).
 */
@Module({
  imports: [
    SharedModule,
    MascotsModule,
    // ClientsModule: o kit com origem `logo` lê `clients.logoUrl` via
    // ClientsService para registrar o logo como personagem de origem (D5).
    ClientsModule,
    // EmailModule: e-mail de conclusão do comercial (plano §10 v1) — envio
    // NÃO bloqueante, tratado no McPipelineService.
    EmailModule,
    // spot-ator-unico (1.6): o beat de oferta lê o catálogo pelo ProductsService.
    ProductsModule,
    // 58: o provedor de imagem do fundo do spot vem do OpenAiImageService (exportado pelo AiModule) e dos arquivos de
    // template-scenes/providers; o TemplateScenesModule nunca é importado.
    AiModule,
    TypeOrmModule.forFeature([
      McCharacterKit,
      McKitCandidate,
      McProject,
      McScene,
      McStep,
      McEvent,
      McPiece,
      McCharacterBibleVersion,
      McSpot,
      McSpotVersion,
      McSpotCandidate,
      McSpotExecution,
      McSpotQuote,
      McProviderCall,
    ]),
  ],
  // CommercialsInsightsController: custos por mês (admin, 8.3) e avisos da janela (4.7).
  controllers: [
    CommercialsController,
    McEventsController,
    CommercialsInsightsController,
    // F2 (6.8): correção por oferta e "atualizar oferta" a partir do catálogo.
    McOfferCarouselController,
    // Peça de ofertas (5.4): edição da peça depois do vídeo existir.
    McPieceProjectController,
    // spot-ator-unico (1.6): criação e leitura do spot.
    SpotController,
    // 56: modo "Compor a peça" (rascunho do descritor por blocos), atrás de MC_SPOT_COMPOSED_ENABLED.
    SpotComposeController,
    // 58: fundo por IA e cores do logo (parte 1 do "Compor a peça").
    SpotComposeBackgroundsController,
    // 62: criação do vídeo a partir do rascunho (multipart: arte, plano da frente, revisão e hash).
    SpotComposeVideoController,
    // 62: arte recapturada do "O preço mudou" no spot composto (multipart, D-19).
    SpotComposedArtController,
    SpotCharacterCutoutController,
    GeneratedArtController,
    // spot-ator-unico (1.19): Bíblia do Personagem v0.
    BibleController,
  ],
  providers: [
    CommercialsService,
    McKitsService,
    McKitViewService,
    McKitCandidatesService,
    McKitTileService,
    McKitBodyTileService,
    McCutoutGuardService,
    McCutoutQualityService,
    McMouthGateService,
    McKitCandidatesProcessor,
    McVoicesService,
    McMaterializerService,
    McPipelineService,
    McProjectActionsService,
    // Ponte arte → projeto (D9): upload da arte e criação a partir dela.
    McArtService,
    McFromArtService,
    // Peça de ofertas configurável (change video-peca-configuravel): CRUD e modelos.
    McPiecesService,
    McFromPieceService,
    McPieceProjectService,
    McPieceBackgroundService,
    McLogoLocatorService,
    McTranslationService,
    McQualityService,
    McScriptProcessor,
    McKitProcessor,
    McKeyframeProcessor,
    McTtsProcessor,
    McTalkingProcessor,
    McPollProcessor,
    McIngestProcessor,
    McAssemblyProcessor,
    McSceneComposeProcessor,
    // Steps de projeto do F1 (D6): composição e finalização na fila mc.ffmpeg.
    McComposeFfmpegProcessor,
    McFinalizeProcessor,
    // F2 (tarefas 6.5–6.8): render Remotion (fila mc.render) e correções por oferta.
    McRenderRemotionProcessor,
    McCarouselRendererService,
    // Peça de ofertas (change video-peca-configuravel, grupo 6): quadro parado na fila mc.render.
    McRenderStillProcessor,
    McStillRendererService,
    McOfferCarouselService,
    McReconcilerService,
    McClipInspectorService,
    // Leituras derivadas (8.3 / 4.7): custo de fornecedor e aviso de janela sobre preço.
    McAdminCostsService,
    McWindowPriceService,
    // spot-ator-unico (1.2): ledger por chamada paga.
    SpotLedgerService,
    // 1.7: compilador do roteiro (TTS por beat, emenda, timeline) e comandos prepare/regenerate-speech.
    SpotStateService,
    SpotExecutionService,
    SpotTtsService,
    SpotCompileService,
    SpotCompileProcessor,
    SpotPrepareService,
    SpotDraftService,
    SpotModelFacingService,
    SpotRendererService,
    SpotFinalizeService,
    SpotAssemblyService,
    SpotService,
    SpotViewService,
    SpotGalleryItemsService,
    SpotCreateSourceService,
    SpotPieceArtService,
    { provide: SpotPieceRenderer, useClass: SharpSpotPieceRenderer },
    SpotBibleService,
    SpotBibleWardrobeService,
    SpotBibleMasterViewService,
    SpotBibleViewService,
    BibleMasterViewProcessor,
    // 1.4/1.5: motores de clipe do spot (Hedra econômico, OmniHuman 2.0 premium atrás da flag).
    SpotHedraAdapter,
    SpotOmniHumanAdapter,
    SpotClipProviderResolver,
    SpotClipProcessor,
    SpotClipService,
    SpotClipCandidateService,
    SpotIngestService,
    SpotComposedClipService,
    SpotAssembleProcessor,
    SpotAssemblyJobService,
    SpotLifecycleService,
    SpotReviewService,
    SpotAutoProduceService,
    SpotOperationsService,
    SpotComposedOfferService,
    SpotSpeechOperationService,
    SpotRoundOpener,
    SpotRoundFinisher,
    SpotAutoRetakeService,
    SpotRoundWatchdog,
    SpotRefundService,
    SpotInspectionService,
    SpotClipInputsService,
    SpotTextVisionService,
    SpotCoverageDetectService,
    ...SPOT_COMPOSE_PROVIDERS,
    // 58: o fundo por IA (fila, ledger e provedor de imagem), fora da lista que a suíte e2e da 56 monta.
    ...SPOT_COMPOSE_BACKGROUND_PROVIDERS,
    // 62: a criação do vídeo (evento, preflight do render e resolvedor de motor), fora da lista que as suítes e2e montam.
    ...SPOT_COMPOSE_VIDEO_PROVIDERS,
    ElevenLabsSttProvider,
    SpotSpokenCheckService,
    SpotQuoteService,
    SpotConfirmService,
    SpotAdminCostsService,
    // 1.20: imagens do personagem por MC_KIT_IMAGE_PROVIDER (gemini | fal | mock).
    GeminiCharacterImage,
    FalFlareCharacterImage,
    CharacterImageService,
    McEnabledGuard,
  ],
})
export class CommercialsModule implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly queue: AnimationQueueService,
    private readonly resourceGuard: ResourceGuardService,
    private readonly scriptProcessor: McScriptProcessor,
    private readonly kitProcessor: McKitProcessor,
    private readonly kitCandidatesProcessor: McKitCandidatesProcessor,
    private readonly keyframeProcessor: McKeyframeProcessor,
    private readonly ttsProcessor: McTtsProcessor,
    private readonly talkingProcessor: McTalkingProcessor,
    private readonly pollProcessor: McPollProcessor,
    private readonly ingestProcessor: McIngestProcessor,
    private readonly assemblyProcessor: McAssemblyProcessor,
    private readonly sceneComposeProcessor: McSceneComposeProcessor,
    private readonly composeFfmpegProcessor: McComposeFfmpegProcessor,
    private readonly finalizeProcessor: McFinalizeProcessor,
    private readonly renderRemotionProcessor: McRenderRemotionProcessor,
    private readonly renderStillProcessor: McRenderStillProcessor,
    private readonly reconciler: McReconcilerService,
    private readonly voices: McVoicesService,
    private readonly bibleMasterViewProcessor: BibleMasterViewProcessor,
    private readonly spotCompileProcessor: SpotCompileProcessor,
    private readonly spotClipProcessor: SpotClipProcessor,
    private readonly spotAssembleProcessor: SpotAssembleProcessor,
    private readonly spotBackgroundProcessor: SpotBackgroundProcessor,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.MC_ENABLED !== 'true') return;
    // Falha cedo com MC_FORMATS ou MC_TALK_ENGINE_* mal escritos (design D2/D13):
    // vale para API e worker — tarifa/limite errados nunca chegam à telemetria.
    parseMcFormats();
    mcTalkEngines();
    assertTalkContinuousEnv();
    // Tabela de tarifas do kit (MC_KIT_PRICES, tarefa 2.6): mal escrita derruba o boot.
    mcModelPrices();
    // spot-ator-unico (1.3): motores e faixa do spot validados no boot.
    assertSpotEnv();
    if (process.env.WORKER_ONLY === 'true') {
      await this.queue.subscribe(
        QUEUES.MC_LLM,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_LLM] ?? 2,
        (d: { stepId: string; projectId?: string }) => this.scriptProcessor.process(d),
      );
      // mc.image transporta TRÊS payloads: kit ({kitId, slot?}), rodada de
      // candidatos ({kitId, candidates: true, roundId}) e keyframe ({stepId})
      // — o dispatcher separa pela forma (uma fila, um consumer). O kit recebe
      // o id do job (estável nas re-entregas do pg-boss): chave da geração
      // para não pagar a descrição canônica de novo (2.6).
      await this.queue.subscribe(
        QUEUES.MC_IMAGE,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_IMAGE] ?? 4,
        (
          d: {
            kitId?: string;
            slot?: number;
            stepId?: string;
            candidates?: boolean;
            roundId?: string;
            bibleMasterView?: boolean;
            bibleVersionId?: string;
            fromReview?: boolean;
            previous?: McKitReferencesJob['previous'];
          },
          jobId: string,
        ) => {
          if (d.bibleMasterView && d.kitId) {
            return this.bibleMasterViewProcessor.process({
              kitId: d.kitId,
              bibleVersionId: d.bibleVersionId as string,
              roundId: d.roundId as string,
            });
          }
          if (!d.kitId) return this.keyframeProcessor.process({ stepId: d.stepId as string });
          if (d.candidates) {
            return this.kitCandidatesProcessor.process({
              kitId: d.kitId,
              roundId: d.roundId as string,
            });
          }
          return this.kitProcessor.process(
            {
              kitId: d.kitId,
              slot: d.slot,
              fromReview: d.fromReview,
              previous: d.previous,
            },
            jobId,
          );
        },
      );
      await this.queue.subscribe(
        QUEUES.MC_TTS,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_TTS] ?? 4,
        (d: { stepId: string }) => this.ttsProcessor.process(d),
      );
      await this.queue.subscribe(
        QUEUES.MC_SUBMIT,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_SUBMIT] ?? 8,
        (d: { stepId: string }) => this.talkingProcessor.process(d),
      );
      // mc.poll NUNCA leva admit: com o guard degradado o poll continua —
      // é ele que detecta timeout e mantém o estado do pipeline vivo (§6.4).
      await this.queue.subscribe(
        QUEUES.MC_POLL,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_POLL] ?? 10,
        (d: { stepId: string; attempt?: number; statusUrl?: string; responseUrl?: string }) =>
          this.pollProcessor.process(d),
      );
      await this.queue.subscribe(
        QUEUES.MC_INGEST,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_INGEST] ?? 2,
        (d: { stepId: string; responseUrl?: string }) => this.ingestProcessor.process(d),
        () => this.resourceGuard.admitHeavyJob(),
      );
      // mc.ffmpeg transporta assembly E scene_compose (v2): o dispatcher usa o
      // `type` do payload e, na falta dele (watchdog/jobs antigos), consulta o step.
      await this.queue.subscribe(
        QUEUES.MC_FFMPEG,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_FFMPEG] ?? 1,
        (d: { stepId: string; type?: string }) => this.dispatchFfmpeg(d),
        () => this.resourceGuard.admitHeavyJob(),
      );
      // mc.render (F2, tarefa 6.5): render Remotion — um navegador por vez, gate
      // do ResourceGuard (CPU/memória), expiração própria (MC_QUEUE_EXPIRE_S).
      // Transporta também o quadro parado da peça de ofertas (`render_still`):
      // o dispatcher separa pelo `type` do payload (ou do step, nos jobs antigos).
      await this.queue.subscribe(
        QUEUES.MC_RENDER,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_RENDER] ?? 1,
        (d: { stepId: string; type?: string; spotId?: string; versionId?: string }) =>
          this.dispatchRender(d),
        () => this.resourceGuard.admitHeavyJob(),
      );
      // spot-ator-unico (1.7): compilador do roteiro; clipes e ingest entram nas tasks 1.9 e 1.10.
      await this.queue.subscribe(
        QUEUES.MC_SPOT,
        MC_QUEUE_CONCURRENCY[QUEUES.MC_SPOT] ?? 3,
        (d: { kind: string } & SpotCompileJob & SpotClipJob) => {
          if (d.kind === 'compile') return this.spotCompileProcessor.process(d);
          return d.kind === 'clip' ? this.spotClipProcessor.process(d) : Promise.resolve();
        },
      );
      // 58: o fundo por IA do "Compor a peça" (uma chamada paga por job, sem retentativa).
      await this.subscribeSpotBackground();
      // Watchdog de steps órfãos (domain/mc-watchdog.ts): repõe jobs de steps
      // cujo job pg-boss morreu (ex.: retries queimados por recusa do guard).
      this.reconciler.start();
      return;
    }
    // Processo API: sincroniza o catálogo de vozes com a conta ElevenLabs (plano §5.3).
    await this.voices.syncCatalog();
  }

  /** Fila do fundo por IA (concorrência 2, `MC_QUEUE_CONCURRENCY`): um job é uma chamada paga ao provedor de imagem. */
  private subscribeSpotBackground(): Promise<void> {
    return this.queue.subscribe(
      QUEUES.MC_SPOT_BACKGROUND,
      MC_QUEUE_CONCURRENCY[QUEUES.MC_SPOT_BACKGROUND] ?? 2,
      (d: { backgroundId: string }) => this.spotBackgroundProcessor.process(d),
    );
  }

  private async dispatchFfmpeg(d: { stepId: string; type?: string }): Promise<void> {
    let type = d.type;
    if (!type) {
      const step = await this.stepType(d.stepId);
      type = step ?? McStepType.ASSEMBLY;
    }
    if (type === McStepType.SCENE_COMPOSE) return this.sceneComposeProcessor.process(d);
    // Steps de projeto do F1 (D6): compose_ffmpeg → finalize na mesma fila.
    if (type === McStepType.COMPOSE_FFMPEG) return this.composeFfmpegProcessor.process(d);
    if (type === McStepType.FINALIZE) return this.finalizeProcessor.process(d);
    return this.assemblyProcessor.process(d);
  }

  private async dispatchRender(d: {
    stepId: string;
    type?: string;
    spotId?: string;
    versionId?: string;
  }): Promise<void> {
    // spot-ator-unico (1.12): montagem do spot (SpotCanvas + finalize) na mesma fila de navegador
    if (d.type === 'spot_assemble') {
      return this.spotAssembleProcessor.process({
        spotId: d.spotId as string,
        versionId: d.versionId as string,
      });
    }
    const type = d.type ?? (await this.stepType(d.stepId)) ?? McStepType.RENDER_REMOTION;
    if (type === McStepType.RENDER_STILL) return this.renderStillProcessor.process(d);
    return this.renderRemotionProcessor.process(d);
  }

  private async stepType(stepId: string): Promise<string | null> {
    const row = await this.dataSource
      .getRepository(McStep)
      .findOne({ where: { id: stepId }, select: ['id', 'type'] });
    return row?.type ?? null;
  }
}
