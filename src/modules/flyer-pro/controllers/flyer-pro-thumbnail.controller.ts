import { Controller, Param, Put, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipValidation } from '../../../common/decorators/skip-validation.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { createFileInterceptor } from '../../../common/utils/multer.util';
import { FlyerProThumbnailService } from '../services/flyer-pro-thumbnail.service';
import { DocumentIdPipe } from './flyer-pro-documents.controller';

/**
 * A miniatura da primeira página do encarte, em controller próprio (o de documentos já está no limite de linhas). O
 * corpo é multipart com o campo `file`; o arquivo é conferido no serviço (422), por isso a validação global é pulada.
 */
@ApiTags('Flyer Pro')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('flyer-pro/documents/:id/thumbnail')
export class FlyerProThumbnailController {
  constructor(private readonly thumbnails: FlyerProThumbnailService) {}

  @Put()
  @SkipValidation()
  @UseInterceptors(createFileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Guarda a miniatura da primeira página (JPEG, PNG ou WebP até 2 MB, reencodada em JPEG de até 640 px de largura); não muda a revisão nem updatedAt do encarte',
  })
  @ApiResponse({
    status: 200,
    description: 'A URL relativa da miniatura, com ?v= novo a cada envio',
    schema: {
      example: {
        success: true,
        data: {
          thumbnailUrl:
            '/uploads/flyer-pro/thumbnails/2c1d7e9b-4f6a-4b1e-9a3d-7e5f0c8b6a21.jpg?v=1765150000000',
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'UNAUTHORIZED: sem token' })
  @ApiResponse({
    status: 404,
    description: 'FLYER_PRO_NOT_FOUND: inexistente, excluído ou id inválido',
  })
  @ApiResponse({
    status: 422,
    description:
      'FLYER_PRO_THUMBNAIL_INVALID: sem arquivo, formato que não é JPEG, PNG ou WebP, mais de 2 MB ou imagem ilegível',
  })
  upload(
    @Param('id', DocumentIdPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.thumbnails.save(id, file);
  }
}
