import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { SKIP_VALIDATION_KEY } from '../../../common/decorators/skip-validation.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { routeParam } from '../../../shared/testing/route-param.testutil';
import type { FlyerProThumbnailService } from '../services/flyer-pro-thumbnail.service';
import { DocumentIdPipe } from './flyer-pro-documents.controller';
import { FlyerProThumbnailController } from './flyer-pro-thumbnail.controller';

describe('FlyerProThumbnailController', () => {
  it('é /flyer-pro/documents/:id/thumbnail (o prefixo /v1 vem do app) e exige o guard JWT', () => {
    expect(Reflect.getMetadata(PATH_METADATA, FlyerProThumbnailController)).toBe(
      'flyer-pro/documents/:id/thumbnail',
    );
    expect(Reflect.getMetadata(GUARDS_METADATA, FlyerProThumbnailController)).toEqual([
      JwtAuthGuard,
    ]);
  });

  it('enviar é PUT na raiz, com o pipe do id e sem a validação global (o arquivo é conferido no serviço)', () => {
    const handler = FlyerProThumbnailController.prototype.upload;

    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('/');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.PUT);
    expect(routeParam(FlyerProThumbnailController, 'upload', 'id')?.pipes).toContain(
      DocumentIdPipe,
    );
    expect(Reflect.getMetadata(SKIP_VALIDATION_KEY, handler)).toBe(true);
  });

  it('passa o id e o arquivo ao serviço e devolve o que ele devolve', async () => {
    const result = { thumbnailUrl: '/uploads/flyer-pro/thumbnails/d1.jpg?v=1' };
    const thumbnails = { save: jest.fn().mockResolvedValue(result) };
    const controller = new FlyerProThumbnailController(
      thumbnails as unknown as FlyerProThumbnailService,
    );
    const file = { buffer: Buffer.from('x'), mimetype: 'image/png' } as Express.Multer.File;

    await expect(controller.upload('d1', file)).resolves.toBe(result);

    expect(thumbnails.save).toHaveBeenCalledWith('d1', file);
  });
});
