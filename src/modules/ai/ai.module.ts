import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { OpenAiImageService } from './openai-image.service';
import { OpenAiDirectorService } from './openai-director.service';
import { OpenAiVisionService } from './openai-vision.service';
import { PixabayService } from './pixabay.service';
import { SpellCheckService } from './spell-check.service';
import { TemplateGenerateService } from './template-generate.service';
import { TemplateElementAssistantService } from './template-element-assistant.service';
import { TemplateImageGeneratorService } from './template-image-generator.service';
import { TemplateLayersGeneratorService } from './template-layers-generator.service';
import { ProductCategorizationService } from './product-categorization.service';
import { FlyerAssemblyPlanService } from './flyer-assembly-plan.service';
import { GalleryEmbeddingService } from './gallery-embedding.service';
import { SocialSectionLayoutService } from './social-section-layout.service';
import { BackgroundRemovalService } from './background-removal.service';
import { MascotScriptService } from './mascot-script.service';
import { OpenAiRetiringModelsWarning } from './openai-retiring-models.service';
import { UploadsModule } from '../uploads/uploads.module';
import { GalleryModule } from '../gallery/gallery.module';
import { GalleryCutoutController } from './gallery-cutout.controller';
import { GalleryCutoutService } from './gallery-cutout.service';
import { TaxonomyService } from './metadata/taxonomy/taxonomy.service';
import { ImageMetadataService } from './metadata/image-metadata.service';
import { ProductNameParserService } from './metadata/product-name-parser.service';
import { FilenameMetadataRecoveryService } from './metadata/filename-metadata-recovery.service';
import { OffResolutionService } from './ean/off-resolution.service';
import { SpreadsheetEanMatchService } from './ean/spreadsheet-ean-match.service';
import { ProductImageMatchV2Service } from './metadata/product-image-match-v2.service';
import { SharedModule } from '../../shared/shared.module';
import { EanMatchAdminController, EanReviewController } from './ean/ean-match.controller';
import { EanMatchJobService } from './ean/ean-match-job.service';
import { EanMatchStore } from './ean/ean-match.store';
import { EAN_ITEM_PROCESSOR, EanMatchRunnerService } from './ean/ean-match-runner.service';
import { EanItemPipelineService } from './ean/ean-item-pipeline.service';
import { EanCandidateService } from './ean/ean-candidate.service';
import { EanReferenceService } from './ean/ean-reference.service';
import { EanJudgeService } from './ean/ean-judge.service';
import { EanCalibrationService } from './ean/ean-calibration.service';
import { EanMatchCommitService } from './ean/ean-match-commit.service';
import { EanReviewService } from './ean/ean-review.service';
import { EmailModule } from '../email/email.module';
import { DotcompanyAdminController } from './ean/dotcompany/dotcompany-admin.controller';
import { DotcompanyBudgetService } from './ean/dotcompany/dotcompany-budget.service';
import { DotcompanyClient } from './ean/dotcompany/dotcompany.client';
import { DotcompanyLookupService } from './ean/dotcompany/dotcompany-lookup.service';
import { DotcompanyMetadataBuilder } from './ean/dotcompany/dotcompany-metadata.builder';
import { DotcompanyPhotoImporter } from './ean/dotcompany/dotcompany-photo.importer';
import { EanImportJobService } from './ean/dotcompany/ean-import-job.service';
import { EanImportStore } from './ean/dotcompany/ean-import.store';
import { EanImportRunner } from './ean/dotcompany/ean-import.runner';
import { FlyerEanResolutionService } from './ean/dotcompany/flyer-ean-resolution.service';

@Module({
  imports: [UploadsModule, GalleryModule, SharedModule, EmailModule],
  controllers: [
    AiController,
    GalleryCutoutController,
    EanMatchAdminController,
    EanReviewController,
    DotcompanyAdminController,
  ],
  providers: [
    AiService,
    GalleryCutoutService,
    OpenAiImageService,
    OpenAiVisionService,
    OpenAiDirectorService,
    PixabayService,
    SpellCheckService,
    TemplateGenerateService,
    TemplateElementAssistantService,
    TemplateImageGeneratorService,
    TemplateLayersGeneratorService,
    ProductCategorizationService,
    FlyerAssemblyPlanService,
    GalleryEmbeddingService,
    SocialSectionLayoutService,
    BackgroundRemovalService,
    MascotScriptService,
    // aviso ao subir (API e worker) de variável de modelo que sai do ar em 2027-01-14 (change 42)
    OpenAiRetiringModelsWarning,
    TaxonomyService,
    ImageMetadataService,
    ProductNameParserService,
    FilenameMetadataRecoveryService,
    OffResolutionService,
    SpreadsheetEanMatchService,
    ProductImageMatchV2Service,
    // Vínculo EAN planilha→galeria (openspec vinculo-ean-planilha-alta-confianca)
    EanMatchJobService,
    EanMatchStore,
    EanMatchRunnerService,
    EanItemPipelineService,
    { provide: EAN_ITEM_PROCESSOR, useExisting: EanItemPipelineService },
    EanCandidateService,
    EanReferenceService,
    EanJudgeService,
    EanCalibrationService,
    EanMatchCommitService,
    EanReviewService,
    // Catálogo DotCompany por EAN (openspec catalogo-dotcompany-ean)
    DotcompanyClient,
    DotcompanyBudgetService,
    DotcompanyLookupService,
    DotcompanyMetadataBuilder,
    DotcompanyPhotoImporter,
    EanImportStore,
    EanImportJobService,
    EanImportRunner,
    FlyerEanResolutionService,
    { provide: 'GalleryEmbeddingService', useExisting: GalleryEmbeddingService },
    { provide: 'ImageMetadataService', useExisting: ImageMetadataService },
  ],
  exports: [
    GalleryEmbeddingService,
    'GalleryEmbeddingService',
    'ImageMetadataService',
    // usado pelo módulo de animações para gerar a imagem base do background
    OpenAiImageService,
    // usado pelo módulo de cenas de template (resposta por visão antes/depois)
    OpenAiVisionService,
    // usado pelo módulo de cenas de template (Diretor, `/responses`)
    OpenAiDirectorService,
    // usado pelo módulo de mascotes para recortar o fundo do PNG enviado
    BackgroundRemovalService,
    // usados pelo job de enriquecimento do Encarte Pro (módulo flyer-pro, change 28; as fases reais são da 29)
    FlyerEanResolutionService,
    ProductCategorizationService,
    SpellCheckService,
  ],
})
export class AiModule {}
