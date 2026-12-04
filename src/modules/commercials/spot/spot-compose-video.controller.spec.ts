import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';
import { SpotComposeVideoController } from './spot-compose-video.controller';

describe('SpotComposeVideoController', () => {
  it('guards na ordem do contrato: JWT (401), McEnabledGuard (MC_DISABLED) e o guard do modo', () => {
    expect(Reflect.getMetadata('__guards__', SpotComposeVideoController)).toEqual([
      JwtAuthGuard,
      McEnabledGuard,
      SpotComposedEnabledGuard,
    ]);
  });

  it('POST commercials/spots/compose/drafts/:id/video, 201 no padrão e o corpo multipart sem o pipe de validação', () => {
    const create = SpotComposeVideoController.prototype.create;

    expect(Reflect.getMetadata(PATH_METADATA, SpotComposeVideoController)).toBe(
      'commercials/spots/compose',
    );
    expect(Reflect.getMetadata(PATH_METADATA, create)).toBe('drafts/:id/video');
    expect(Reflect.getMetadata(METHOD_METADATA, create)).toBe(1);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, create)).toBe(201);
    expect(Reflect.getMetadata('skipValidation', create)).toBe(true);
  });
});
