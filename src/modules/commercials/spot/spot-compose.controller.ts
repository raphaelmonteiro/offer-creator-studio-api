import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { requireSpotComposedConfig } from './domain/spot-compose-config';
import {
  CreateSpotComposeDraftDto,
  ListSpotComposeDraftsQueryDto,
  SaveSpotComposeDraftDto,
  ValidateSpotComposeDto,
} from './dto/spot-compose-draft.dto';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';
import { SpotComposeDraftSaveService } from './services/spot-compose-draft-save.service';
import { SpotComposeDraftDuplicateService } from './services/spot-compose-draft-duplicate.service';
import { SpotComposeDraftService } from './services/spot-compose-draft.service';
import {
  composeAssessmentView,
  composeDraftView,
  SpotComposeDraftView,
} from './services/spot-compose-draft-view';

const NOT_FOUND = {
  status: 404,
  description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED ou SPOT_COMPOSE_DRAFT_NOT_FOUND',
};
const INVALID = {
  status: 400,
  description: 'Corpo inválido (pipe) ou SPOT_COMPOSE_DOCUMENT_INVALID, com details.path',
};
const RULE = {
  status: 422,
  description:
    'Regra do descritor (SPOT_COMPOSE_*, SPOT_OFFER_*, SPOT_TEXT_HAS_PRICE) ou BIBLE_NOT_APPROVED',
};

/**
 * Rotas do modo "Compor a peça" (change 56, design "API contract"): o rascunho do descritor por blocos e a conferência
 * sem gravar. A ordem dos guards é a do contrato: `JwtAuthGuard` (401), `McEnabledGuard` (404 `MC_DISABLED`) e
 * `SpotComposedEnabledGuard` (404 `SPOT_COMPOSED_DISABLED`). O usuário é sempre o do token; rascunho de outro usuário é 404.
 */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard, SpotComposedEnabledGuard)
@Controller('commercials/spots/compose')
export class SpotComposeController {
  constructor(
    private readonly drafts: SpotComposeDraftService,
    private readonly saver: SpotComposeDraftSaveService,
    private readonly duplicator: SpotComposeDraftDuplicateService,
  ) {}

  @Post('drafts')
  @ApiOperation({
    summary:
      'Compor a peça: cria o rascunho (201; 200 com o mesmo rascunho para a mesma creationKey). Sem document nasce a peça nova. A resposta traz galleryImageUrls, o url da foto de cada card',
  })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  @ApiResponse(RULE)
  async create(
    @CurrentUser() user: { id: string },
    @Body() dto: CreateSpotComposeDraftDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SpotComposeDraftView> {
    const config = requireSpotComposedConfig();
    const { state, created } = await this.drafts.create(user.id, dto, config);
    if (!created) res.status(200);
    return composeDraftView(state, config);
  }

  @Get('drafts')
  @ApiOperation({
    summary: 'Compor a peça: lista paginada dos rascunhos do usuário que ainda não viraram vídeo',
  })
  @ApiResponse(INVALID)
  list(@CurrentUser() user: { id: string }, @Query() query: ListSpotComposeDraftsQueryDto) {
    return this.drafts.list(user.id, query, requireSpotComposedConfig());
  }

  @Get('drafts/:id')
  @ApiOperation({
    summary:
      'Compor a peça: reabre o rascunho com as pendências recalculadas e galleryImageUrls, o url da foto de cada card',
  })
  @ApiResponse(NOT_FOUND)
  async get(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SpotComposeDraftView> {
    const config = requireSpotComposedConfig();
    return composeDraftView(await this.drafts.get(user.id, id, config), config);
  }

  @Put('drafts/:id')
  @ApiOperation({
    summary:
      'Compor a peça: salva o rascunho inteiro (CAS por expectedRevision; o mesmo mutationId devolve replayed: true sem gravar). A resposta traz galleryImageUrls, o url da foto de cada card',
  })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  @ApiResponse({ status: 409, description: 'REVISION_CONFLICT, com details.currentRevision' })
  @ApiResponse({ status: 422, description: RULE.description + ' ou SPOT_COMPOSE_DRAFT_CONVERTED' })
  async save(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveSpotComposeDraftDto,
  ): Promise<SpotComposeDraftView & { replayed: boolean }> {
    const config = requireSpotComposedConfig();
    const { replayed, ...state } = await this.saver.save(user.id, id, dto, config);
    return { ...composeDraftView(state, config), replayed };
  }

  @Post('drafts/:id/duplicate')
  @ApiOperation({
    summary:
      'Compor a peça: cria uma cópia editável da peça (também a que já virou vídeo), sem custo',
  })
  @ApiResponse(NOT_FOUND)
  async duplicate(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SpotComposeDraftView> {
    const config = requireSpotComposedConfig();
    return composeDraftView(await this.duplicator.duplicate(user.id, id, config), config);
  }

  @Delete('drafts/:id')
  @ApiOperation({ summary: 'Compor a peça: apaga o rascunho do usuário' })
  @ApiResponse(NOT_FOUND)
  remove(@CurrentUser() user: { id: string }, @Param('id', ParseUUIDPipe) id: string) {
    return this.drafts.remove(user.id, id);
  }

  @Post('validate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Compor a peça: confere o descritor e devolve as pendências, sem gravar',
  })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  @ApiResponse(RULE)
  async validate(@CurrentUser() user: { id: string }, @Body() dto: ValidateSpotComposeDto) {
    const config = requireSpotComposedConfig();
    return composeAssessmentView(await this.drafts.validate(user.id, dto, config), config);
  }
}
