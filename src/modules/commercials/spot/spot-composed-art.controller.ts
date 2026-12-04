import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import type { Request } from 'express';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { SkipValidation } from '../../../common/decorators/skip-validation.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { fileUploadOptions } from '../../../common/utils/multer.util';
import { McEnabledGuard } from '../mc-enabled.guard';
import { requireSpotComposedConfig } from './domain/spot-compose-config';
import { parseComposedArtRequest } from './domain/spot-composed-art-body';
import type { SpotComposeVideoFiles } from './domain/spot-compose-video-body';
import {
  SpotComposedArtUploadResult,
  SpotComposedArtUploadService,
} from './services/spot-composed-art-upload.service';
import { validateComposeDescriptorBody } from './dto/validate-compose-descriptor-body';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const BODY = {
  schema: {
    type: 'object',
    required: ['art', 'descriptor'],
    properties: {
      art: { type: 'string', format: 'binary' },
      foreground: { type: 'string', format: 'binary' },
      descriptor: { type: 'string', description: 'JSON do descritor novo da peça (um objeto)' },
    },
  },
};
const INVALID = {
  status: 400,
  description: 'Forma do corpo, SPOT_COMPOSE_DOCUMENT_INVALID ou SPOT_COMPOSE_ART_INVALID',
};
const NOT_FOUND = {
  status: 404,
  description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED, SPOT_NOT_FOUND ou referência do descritor',
};
const REFUSED = {
  status: 422,
  description:
    'SPOT_COMPOSED_ONLY, regra da 56 no descritor, SPOT_COMPOSED_CHANGE_INVALID, SPOT_OFFER_UNCHANGED ou SPOT_COMPOSE_ART_MISMATCH',
};

/**
 * A arte recapturada do "O preço mudou" no spot composto (change 62, D-19). Guards na ordem da 56: `JwtAuthGuard` (401),
 * `McEnabledGuard` (404 `MC_DISABLED`) e `SpotComposedEnabledGuard` (404 `SPOT_COMPOSED_DISABLED`). Multipart: o pipe global não
 * confere este corpo (`@SkipValidation()`, e ele deixa passar o corpo `{}`), então a forma é conferida por
 * `parseComposedArtRequest` e o descritor, pelas mesmas regras do pipe, por `validateComposeDescriptorBody`.
 */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard, SpotComposedEnabledGuard)
@Controller('commercials/spots')
export class SpotComposedArtController {
  constructor(private readonly uploads: SpotComposedArtUploadService) {}

  @Post(':id/composed-art')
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
  @ApiBody(BODY)
  @ApiOperation({
    summary:
      'Arte recapturada para o preço mudou: confere o descritor e a arte e devolve o uploadId de uso único',
  })
  @ApiResponse({ status: 201, description: '{ uploadId, cardId, spoken }' })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  @ApiResponse(REFUSED)
  @HttpCode(201)
  async upload(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { files?: SpotComposeVideoFiles },
  ): Promise<SpotComposedArtUploadResult> {
    const request = parseComposedArtRequest(req.body, req.files);
    const descriptor = await validateComposeDescriptorBody(request.descriptor);
    return this.uploads.upload(
      user.id,
      id,
      { ...request, descriptor },
      requireSpotComposedConfig(),
    );
  }
}
