import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  HttpCode,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { BibleRevisionDto, MasterViewDto, PatchBibleDto } from './dto/bible.dto';
import { SpotBibleMasterViewService } from './services/spot-bible-master-view.service';
import { SpotBibleService } from './services/spot-bible.service';

/** Rotas da Bíblia do Personagem v0 (design 6), sob JWT + `McEnabledGuard`; `:kitId` é o personagem. */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard)
@Controller('commercials/characters/:kitId/bible')
export class BibleController {
  constructor(
    private readonly bible: SpotBibleService,
    private readonly masterViews: SpotBibleMasterViewService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Bíblia: rascunho, versão aprovada e histórico' })
  get(@CurrentUser() user: { id: string }, @Param('kitId', ParseUUIDPipe) kitId: string) {
    return this.bible.get(user.id, kitId);
  }

  @Post()
  @ApiOperation({ summary: 'Bíblia: cria a v1 em rascunho (idempotente)' })
  async create(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { created, view } = await this.bible.create(user.id, kitId);
    res.status(created ? 201 : 200);
    return view;
  }

  @Patch()
  @ApiOperation({ summary: 'Bíblia: ficha, voz e léxico (versão aprovada gera a N+1)' })
  patch(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Body() dto: PatchBibleDto,
  ) {
    return this.bible.patch(user.id, kitId, dto);
  }

  @Post('wardrobe-suggestion')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bíblia: preenche o figurino com a IA a partir da imagem' })
  wardrobe(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Body() dto: BibleRevisionDto,
  ) {
    return this.bible.suggestWardrobe(user.id, kitId, dto);
  }

  @Post('master-view')
  @HttpCode(202)
  @ApiOperation({ summary: 'Bíblia: gera a rodada de candidatos da vista mestre' })
  masterView(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Body() dto: MasterViewDto,
  ) {
    return this.masterViews.startMasterView(user.id, kitId, dto);
  }

  @Post('master-view/:candidateId/choose')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bíblia: escolhe a vista mestre (idempotente)' })
  choose(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Param('candidateId', ParseUUIDPipe) candidateId: string,
    @Body() dto: BibleRevisionDto,
  ) {
    return this.masterViews.chooseMasterView(user.id, kitId, candidateId, dto);
  }

  @Post('approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bíblia: aprovação única (repetir devolve a aprovada)' })
  approve(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Body() dto: BibleRevisionDto,
  ) {
    return this.bible.approve(user.id, kitId, dto);
  }

  @Get('versions/:version')
  @ApiOperation({ summary: 'Bíblia: uma versão' })
  version(
    @CurrentUser() user: { id: string },
    @Param('kitId', ParseUUIDPipe) kitId: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.bible.getVersion(user.id, kitId, version);
  }
}
