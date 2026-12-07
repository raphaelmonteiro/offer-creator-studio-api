import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GalleryCutoutService } from './gallery-cutout.service';

@ApiTags('ai')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('ai/gallery-images')
export class GalleryCutoutController {
  constructor(private readonly cutouts: GalleryCutoutService) {}

  @Post(':id/remove-background')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cria a cópia sem fundo de uma foto da Galeria (a original fica)' })
  removeBackground(@Param('id', ParseUUIDPipe) id: string) {
    return this.cutouts.cutout(id);
  }
}
