import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { GeneratedArtController } from './generated-art.controller';

describe('GeneratedArtController', () => {
  const pieces = {
    assemble: jest.fn().mockResolvedValue('montada'),
    get: jest.fn().mockResolvedValue('relida'),
  };
  const controller = new GeneratedArtController(pieces as never);

  it('é protegida por JwtAuthGuard (401 sem token) e McEnabledGuard (404 MC_DISABLED)', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, GeneratedArtController)).toEqual([
      JwtAuthGuard,
      McEnabledGuard,
    ]);
    expect(Reflect.getMetadata('path', GeneratedArtController)).toBe(
      'commercials/spots/generated-art',
    );
  });

  it('delega sempre com o usuário do token', async () => {
    await expect(controller.assemble({ id: 'u1' }, { items: [] } as never)).resolves.toBe(
      'montada',
    );
    await expect(controller.get({ id: 'u1' }, 'asset')).resolves.toBe('relida');
    expect(pieces.assemble).toHaveBeenCalledWith('u1', { items: [] });
    expect(pieces.get).toHaveBeenCalledWith('u1', 'asset');
  });
});
