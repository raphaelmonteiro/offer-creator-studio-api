import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { GeneratedSpotArtDto } from './dto/generated-art.dto';
import { SpotPieceArtService } from './services/spot-piece-art.service';

/** Montagem e prévia da peça do spot (design 3). JWT + `McEnabledGuard`; sem custo de provedor. */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard)
@Controller('commercials/spots/generated-art')
export class GeneratedArtController {
  constructor(private readonly pieces: SpotPieceArtService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Spot: monta a peça (fundo + grade + janela) e devolve a prévia' })
  assemble(@CurrentUser() user: { id: string }, @Body() dto: GeneratedSpotArtDto) {
    return this.pieces.assemble(user.id, dto);
  }

  @Get(':assetId')
  @ApiOperation({ summary: 'Spot: relê uma peça montada' })
  get(@CurrentUser() user: { id: string }, @Param('assetId', ParseUUIDPipe) assetId: string) {
    return this.pieces.get(user.id, assetId);
  }
}
