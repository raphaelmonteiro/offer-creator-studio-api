import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { SpotComposedArtController } from './spot-composed-art.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

describe('SpotComposedArtController', () => {
  it('guards na ordem do contrato: JWT (401), McEnabledGuard (MC_DISABLED) e o guard do modo', () => {
    expect(Reflect.getMetadata('__guards__', SpotComposedArtController)).toEqual([
      JwtAuthGuard,
      McEnabledGuard,
      SpotComposedEnabledGuard,
    ]);
  });

  it('POST commercials/spots/:id/composed-art, 201 e o corpo multipart sem o pipe de validação', () => {
    const upload = SpotComposedArtController.prototype.upload;

    expect(Reflect.getMetadata(PATH_METADATA, SpotComposedArtController)).toBe('commercials/spots');
    expect(Reflect.getMetadata(PATH_METADATA, upload)).toBe(':id/composed-art');
    expect(Reflect.getMetadata(METHOD_METADATA, upload)).toBe(1);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, upload)).toBe(201);
    expect(Reflect.getMetadata('skipValidation', upload)).toBe(true);
  });
});
