import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { spotErrorToHttp } from './domain/spot-errors';
import { SpotCharacterCutoutQueryDto } from './dto/spot-character-cutout-query.dto';
import { SpotCharacterCutoutView } from './services/spot-character-cutout-view';
import { SpotCharacterCutoutService } from './services/spot-character-cutout.service';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

/**
 * A prévia do recorte do personagem do modo "Compor a peça" (change 61, D-12): a figura com alfa e as medidas dela, sem
 * custo e sem fila. Mesmos guards das rotas do modo (JWT, `McEnabledGuard`, `SpotComposedEnabledGuard`), no mesmo
 * prefixo. O usuário é sempre o do token: kit de outro usuário é 404.
 */
@ApiTags('commercials')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, McEnabledGuard, SpotComposedEnabledGuard)
@Controller('commercials/spots/compose')
export class SpotCharacterCutoutController {
  constructor(private readonly cutouts: SpotCharacterCutoutService) {}

  @Get('character-cutout')
  @ApiOperation({
    summary:
      'Compor a peça: a figura recortada do personagem (kit e versão da ficha) com pescoço, rosto, linhas padrão e faixas da silhueta',
  })
  @ApiResponse({
    status: 400,
    description:
      'BAD_REQUEST (kitId que não é UUID ou bibleVersion que não é inteiro ≥ 1; details traz a lista de mensagens)',
  })
  @ApiResponse({
    status: 404,
    description: 'MC_DISABLED, SPOT_COMPOSED_DISABLED ou BIBLE_NOT_FOUND',
  })
  @ApiResponse({
    status: 422,
    description: 'BIBLE_NOT_APPROVED (rascunho) ou SPOT_CHARACTER_CUTOUT_FAILED (details.reason)',
  })
  async preview(
    @CurrentUser() user: { id: string },
    @Query() query: SpotCharacterCutoutQueryDto,
  ): Promise<SpotCharacterCutoutView> {
    try {
      return await this.cutouts.preview(user.id, query.kitId, query.bibleVersion);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }
}
