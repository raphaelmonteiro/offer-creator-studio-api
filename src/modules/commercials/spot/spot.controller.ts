import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  ParseUUIDPipe,
  HttpCode,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { CreateSpotDto, ListSpotsQueryDto } from './dto/create-spot.dto';
import { SpotRevisionDto } from './dto/spot-command.dto';
import { SpotConfirmDto, SpotQuoteDto } from './dto/spot-operation.dto';
import { UpdateSpotDraftDto, ValidateRegionDto } from './dto/update-spot-draft.dto';
import { SpotDraftService } from './services/spot-draft.service';
import { SpotCommandResult, SpotPrepareService } from './services/spot-prepare.service';
import { SpotConfirmService } from './services/spot-confirm.service';
import { SpotQuoteService } from './services/spot-quote.service';
import { SpotService } from './services/spot.service';

/**
 * Rotas do `spot` (design 7.3). JWT + `McEnabledGuard` (404 `MC_DISABLED`); recurso de outro
 * usuário é 404. Esta task traz criação e leitura; o resto das rotas chega nas tasks 1.7 em diante.
 */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard)
@Controller('commercials/spots')
export class SpotController {
  constructor(
    private readonly spots: SpotService,
    private readonly prepareService: SpotPrepareService,
    private readonly draftService: SpotDraftService,
    private readonly quoteService: SpotQuoteService,
    private readonly confirmService: SpotConfirmService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Spot: cria o rascunho (versão 1), sem chamada paga' })
  create(@CurrentUser() user: { id: string }, @Body() dto: CreateSpotDto) {
    return this.spots.create(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Spot: lista paginada do usuário' })
  list(@CurrentUser() user: { id: string }, @Query() query: ListSpotsQueryDto) {
    return this.spots.list(user.id, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Spot: detalhe com a versão corrente' })
  get(@CurrentUser() user: { id: string }, @Param('id', ParseUUIDPipe) id: string) {
    return this.spots.get(user.id, id);
  }

  @Get(':id/versions/:n')
  @ApiOperation({ summary: 'Spot: uma versão' })
  version(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Param('n', ParseIntPipe) n: number,
  ) {
    return this.spots.getVersion(user.id, id, n);
  }

  @Patch(':id/draft')
  @ApiOperation({
    summary: 'Spot: edita o rascunho (região, cobertura, ofertas, textos); sem custo',
  })
  updateDraft(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSpotDraftDto,
  ) {
    return this.draftService.update(user.id, id, dto);
  }

  @Post(':id/region/validate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Spot: valida a região do personagem contra os blocos cobertos' })
  validateRegion(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ValidateRegionDto,
  ) {
    return this.draftService.validate(user.id, id, dto);
  }

  @Post(':id/prepare')
  @HttpCode(202)
  @ApiOperation({ summary: 'Spot: prepara o roteiro (TTS por beat, emenda, duração); idempotente' })
  async prepare(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SpotRevisionDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, await this.prepareService.prepare(user.id, id, dto.expectedRevision));
  }

  @Post(':id/beats/:beatId/regenerate-speech')
  @HttpCode(202)
  @ApiOperation({ summary: 'Spot: refaz só a fala de uma frase (máx. 3 por frase e versão)' })
  async regenerateSpeech(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Param('beatId', ParseUUIDPipe) beatId: string,
    @Body() dto: SpotRevisionDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.prepareService.regenerateSpeech(
      user.id,
      id,
      beatId,
      dto.expectedRevision,
    );
    return this.reply(res, result);
  }

  @Post(':id/operations/quote')
  @HttpCode(200)
  @ApiOperation({ summary: 'Spot: cotação em créditos de uma operação (não gasta nada)' })
  quote(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SpotQuoteDto,
  ) {
    return this.quoteService.quote(user.id, id, dto);
  }

  @Post(':id/operations/confirm')
  @HttpCode(202)
  @ApiOperation({ summary: 'Spot: confirma a cotação (cobra os créditos cotados; idempotente)' })
  async confirm(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SpotConfirmDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, await this.confirmService.confirm(user.id, id, dto));
  }

  /** Repetição devolve o estado atual com 200; comando novo, 202 (design 7.3). */
  private reply(res: Response, result: SpotCommandResult) {
    if (result.replayed) res.status(200);
    return result.view;
  }
}
