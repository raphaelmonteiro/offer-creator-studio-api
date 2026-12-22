import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { flyerProMissingFields } from '../domain/flyer-pro.errors';
import { PhotoMeasuresResponseDto } from '../dto/flyer-pro-photo-measures-response.dto';
import { PhotoMeasuresDto } from '../dto/flyer-pro-photo-measures.dto';
import { FlyerProPhotoMeasureService } from '../services/flyer-pro-photo-measure.service';

/**
 * A medida das fotos (change 71): a caixa do produto, o fundo, a quantidade e a embalagem de fotos da Galeria. Qualquer
 * usuário logado pode usar; nada é gravado no encarte, e repetir o pedido dá a mesma resposta.
 */
@ApiTags('Flyer Pro')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('flyer-pro/photo-measures')
export class FlyerProPhotoMeasuresController {
  constructor(private readonly photoMeasures: FlyerProPhotoMeasureService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Mede e guarda na Galeria as fotos que ainda não têm medida e devolve a de todas (até 50 por pedido); não usa IA nem serviço pago',
  })
  @ApiResponse({ status: 200, type: PhotoMeasuresResponseDto })
  @ApiResponse({
    status: 400,
    description:
      'BAD_REQUEST: lista vazia, mais de 50 ids, id que não é UUID, campo desconhecido ou corpo {}',
  })
  @ApiResponse({ status: 401, description: 'UNAUTHORIZED: sem token ou token inválido' })
  async measure(@Body() dto: PhotoMeasuresDto) {
    // O pipe global pula o corpo `{}`.
    if (!Array.isArray(dto.galleryImageIds)) throw flyerProMissingFields(['galleryImageIds']);
    return { items: await this.photoMeasures.measure(dto.galleryImageIds) };
  }
}
