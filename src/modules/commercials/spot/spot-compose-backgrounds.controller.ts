import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { parseBackgroundRequest } from './domain/spot-background-request';
import { requireSpotComposedConfig } from './domain/spot-compose-config';
import {
  SpotBackgroundListService,
  SpotBackgroundList,
} from './services/spot-background-list.service';
import { SpotLogoColorsService, SpotLogoColorsView } from './services/spot-logo-colors.service';
import { SpotBackgroundRequestService } from './services/spot-background-request.service';
import { backgroundView, SpotBackgroundView } from './services/spot-background-view';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

/**
 * Parte 1 (fundo) do modo "Compor a peça" (change 58, design "API contract"). A ordem dos guards é a da 56:
 * `JwtAuthGuard` (401), `McEnabledGuard` (404 `MC_DISABLED`) e `SpotComposedEnabledGuard` (404 `SPOT_COMPOSED_DISABLED`).
 * O usuário é sempre o do token; rascunho de outro usuário é 404 `SPOT_COMPOSE_DRAFT_NOT_FOUND`.
 */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard, SpotComposedEnabledGuard)
@Controller('commercials/spots/compose')
export class SpotComposeBackgroundsController {
  constructor(
    private readonly requests: SpotBackgroundRequestService,
    private readonly lists: SpotBackgroundListService,
    private readonly logoColors: SpotLogoColorsService,
  ) {}

  /** O corpo chega como `unknown` de propósito: o pipe global responderia só `BAD_REQUEST`, e o contrato pede o código do fundo. */
  @Post('drafts/:id/backgrounds')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Compor a peça: pede um fundo por IA (202; 200 com replayed: true para a mesma requestKey). A imagem sai em segundo plano',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['requestKey', 'format', 'prompt'],
      additionalProperties: false,
      properties: {
        requestKey: { type: 'string', format: 'uuid' },
        format: { type: 'string', enum: ['9:16', '4:5'] },
        prompt: { type: 'string', minLength: 1, maxLength: 300 },
        parentId: { type: 'string', format: 'uuid', description: 'O fundo que o pedido ajusta' },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'SPOT_COMPOSE_BACKGROUND_REQUEST_INVALID, com details.field',
  })
  @ApiResponse({
    status: 404,
    description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED ou SPOT_COMPOSE_DRAFT_NOT_FOUND',
  })
  @ApiResponse({
    status: 409,
    description: 'SPOT_COMPOSE_BACKGROUND_BUSY, com details.generatingId',
  })
  @ApiResponse({
    status: 422,
    description:
      'SPOT_COMPOSE_DRAFT_CONVERTED, SPOT_COMPOSE_BACKGROUND_PROMPT_REFUSED, SPOT_COMPOSE_BACKGROUND_PARENT_INVALID, SPOT_COMPOSE_BACKGROUND_LIMIT_REACHED ou SPOT_COMPOSE_BACKGROUND_ATTEMPTS_LIMIT',
  })
  async request(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SpotBackgroundView & { replayed: boolean }> {
    const request = parseBackgroundRequest(body);
    const { background, replayed } = await this.requests.request(
      { userId: user.id, draftId: id },
      request,
      requireSpotComposedConfig(),
    );
    if (replayed) res.status(200);
    return { ...backgroundView(background), replayed };
  }

  @Get('drafts/:id/backgrounds')
  @ApiOperation({
    summary:
      'Compor a peça: lista as tentativas de fundo por IA do rascunho, com o resumo (count, remaining, spentUsd...). Expira a geração presa há mais de 5 min',
  })
  @ApiResponse({
    status: 404,
    description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED ou SPOT_COMPOSE_DRAFT_NOT_FOUND',
  })
  list(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SpotBackgroundList> {
    return this.lists.list({ userId: user.id, draftId: id }, requireSpotComposedConfig());
  }

  @Get('clients/:clientId/logo-colors')
  @ApiOperation({
    summary:
      'Compor a peça: até 3 cores do logo do cliente (hasLogo false sem logo ou sem o arquivo; colors vazio para logo só branco ou transparente)',
  })
  @ApiResponse({
    status: 404,
    description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED ou CLIENT_NOT_FOUND',
  })
  logoColorsOf(@Param('clientId', ParseUUIDPipe) clientId: string): Promise<SpotLogoColorsView> {
    return this.logoColors.colorsOf(clientId);
  }
}
