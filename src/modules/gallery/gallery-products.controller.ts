import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { QueryGalleryDto } from './dto/query-gallery.dto';
import { GalleryProductInfoService } from './gallery-product-info.service';
import { GalleryService } from './gallery.service';

/**
 * As leituras da Galeria de Produtos: a lista com o resumo do produto em cada foto, as contagens dos atalhos e a
 * foto aberta com os metadados. Mesmo prefixo de `GalleryController`, que tem de vir antes no `controllers` do
 * módulo: `GET :id` casaria com `GET folders` se fosse registrado primeiro.
 */
@ApiTags('Gallery')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('gallery')
export class GalleryProductsController {
  constructor(
    private readonly galleryService: GalleryService,
    private readonly productInfo: GalleryProductInfoService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista imagens com paginação e filtros' })
  @ApiResponse({ status: 200, description: 'Lista de imagens, cada uma com o resumo do produto' })
  async listImages(@Query() query: QueryGalleryDto) {
    return this.productInfo.attachProducts(await this.galleryService.listImages(query));
  }

  @Get('counts')
  @ApiOperation({ summary: 'Contagens da Galeria de Produtos (sem EAN, com cliente, leitura…)' })
  @ApiResponse({ status: 200, description: 'Contagens' })
  counts() {
    return this.productInfo.counts();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Foto aberta: arquivo, pasta, clientes, resumo e metadados da leitura' })
  @ApiResponse({ status: 200, description: 'Detalhe da imagem' })
  @ApiResponse({ status: 404, description: 'Imagem não encontrada' })
  imageDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.productInfo.detail(id);
  }
}
