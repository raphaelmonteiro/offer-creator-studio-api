import { HttpException, NotFoundException } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { McEnabledGuard } from '../mc-enabled.guard';
import { SpotRuleError } from './domain/spot-errors';
import { SpotCharacterCutoutController } from './spot-character-cutout.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const KIT = '00000000-0000-4000-8000-000000000002';

function setup(preview: jest.Mock) {
  const controller = new SpotCharacterCutoutController({ preview } as never);
  return {
    controller,
    call: () => controller.preview({ id: 'u1' }, { kitId: KIT, bibleVersion: 3 }),
  };
}

describe('SpotCharacterCutoutController', () => {
  it('guards na ordem do modo: JWT (401), McEnabledGuard e o guard do modo (404)', () => {
    expect(Reflect.getMetadata('__guards__', SpotCharacterCutoutController)).toEqual([
      JwtAuthGuard,
      McEnabledGuard,
      SpotComposedEnabledGuard,
    ]);
  });

  it('GET commercials/spots/compose/character-cutout', () => {
    const handler = SpotCharacterCutoutController.prototype.preview;
    expect(Reflect.getMetadata(PATH_METADATA, SpotCharacterCutoutController)).toBe(
      'commercials/spots/compose',
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('character-cutout');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(0);
  });

  it('pede a prévia do usuário do token, do kit e da versão da query, e devolve a resposta do serviço', async () => {
    const view = { kitId: KIT, bibleVersion: 3 };
    const preview = jest.fn().mockResolvedValue(view);
    expect(await setup(preview).call()).toBe(view);
    expect(preview).toHaveBeenCalledWith('u1', KIT, 3);
  });

  it('recusa de regra vira 422 com code, message e details', async () => {
    const refusal = new SpotRuleError('SPOT_CHARACTER_CUTOUT_FAILED', 'Não foi possível.', {
      reason: 'NO_FIGURE',
    });
    const err: HttpException = await setup(jest.fn().mockRejectedValue(refusal))
      .call()
      .catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(422);
    expect(err.getResponse()).toEqual({
      code: 'SPOT_CHARACTER_CUTOUT_FAILED',
      message: 'Não foi possível.',
      details: { reason: 'NO_FIGURE' },
    });
  });

  it('o 404 do serviço segue como veio', async () => {
    const notFound = new NotFoundException({
      code: 'BIBLE_NOT_FOUND',
      message: 'Personagem não encontrado.',
    });
    await expect(setup(jest.fn().mockRejectedValue(notFound)).call()).rejects.toBe(notFound);
  });
});
