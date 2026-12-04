import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { SkipValidation } from '../../../common/decorators/skip-validation.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { fileUploadOptions } from '../../../common/utils/multer.util';
import { McEnabledGuard } from '../mc-enabled.guard';
import { requireSpotComposedConfig } from './domain/spot-compose-config';
import { parseComposeVideoRequest, SpotComposeVideoFiles } from './domain/spot-compose-video-body';
import {
  SpotComposeVideoResult,
  SpotComposeVideoService,
} from './services/spot-compose-video.service';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const REFUSED = {
  status: 422,
  description:
    'SPOT_COMPOSE_DESCRIPTOR_CHANGED, SPOT_COMPOSE_NOT_READY (details.issues), RENDER_UNAVAILABLE, SPOT_COMPOSE_ART_MISMATCH, BIBLE_NOT_APPROVED, SPOT_TIER_UNAVAILABLE, SPOT_CHARACTER_CUTOUT_FAILED, SPOT_REGION_INVALID ou SPOT_TIER_CEILING_EXCEEDED',
};

/**
 * Criação do vídeo do "Compor a peça" (change 62, D-15). Guards na ordem da 56: `JwtAuthGuard` (401), `McEnabledGuard`
 * (404 `MC_DISABLED`) e `SpotComposedEnabledGuard` (404 `SPOT_COMPOSED_DISABLED`). Multipart: o pipe global não confere este
 * corpo (`@SkipValidation()`, e ele deixa passar o corpo `{}`), então a forma é conferida por `parseComposeVideoRequest`.
 */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard, SpotComposedEnabledGuard)
@Controller('commercials/spots/compose')
export class SpotComposeVideoController {
  constructor(private readonly video: SpotComposeVideoService) {}

  @Post('drafts/:id/video')
  @SkipValidation()
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'art', maxCount: 1 },
        { name: 'foreground', maxCount: 1 },
      ],
      fileUploadOptions,
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['art', 'expectedRevision', 'descriptorHash'],
      properties: {
        art: { type: 'string', format: 'binary' },
        foreground: { type: 'string', format: 'binary' },
        expectedRevision: { type: 'integer', minimum: 1 },
        descriptorHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
      },
    },
  })
  @ApiOperation({
    summary:
      'Compor a peça: cria o vídeo do rascunho (201; 200 com replayed: true quando o rascunho já virou vídeo)',
  })
  @ApiResponse({ status: 400, description: 'Forma do corpo ou SPOT_COMPOSE_ART_INVALID' })
  @ApiResponse({
    status: 404,
    description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED ou SPOT_COMPOSE_DRAFT_NOT_FOUND',
  })
  @ApiResponse({ status: 409, description: 'REVISION_CONFLICT, com details.currentRevision' })
  @ApiResponse(REFUSED)
  @HttpCode(201)
  async create(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { files?: SpotComposeVideoFiles },
    @Res({ passthrough: true }) res: Response,
  ): Promise<SpotComposeVideoResult> {
    const request = parseComposeVideoRequest(req.body, req.files);
    const result = await this.video.create(user.id, id, request, requireSpotComposedConfig());
    if (result.replayed) res.status(200);
    return result;
  }
}
