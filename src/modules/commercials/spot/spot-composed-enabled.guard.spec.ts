import { HttpException } from '@nestjs/common';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

describe('SpotComposedEnabledGuard', () => {
  const guard = new SpotComposedEnabledGuard();
  const saved = { flag: process.env.MC_SPOT_COMPOSED_ENABLED, formats: process.env.MC_FORMATS };

  function setEnv(flag: string | undefined, formats: string | undefined): void {
    if (flag === undefined) delete process.env.MC_SPOT_COMPOSED_ENABLED;
    else process.env.MC_SPOT_COMPOSED_ENABLED = flag;
    if (formats === undefined) delete process.env.MC_FORMATS;
    else process.env.MC_FORMATS = formats;
  }

  afterEach(() => setEnv(saved.flag, saved.formats));

  function refusal(): HttpException {
    try {
      guard.canActivate();
    } catch (err) {
      return err as HttpException;
    }
    throw new Error('o guard deixou passar');
  }

  function expectDisabled(): void {
    const err = refusal();
    expect(err.getStatus()).toBe(404);
    expect(err.getResponse()).toEqual({
      code: 'SPOT_COMPOSED_DISABLED',
      message: 'Recurso não disponível',
    });
  }

  it('flag ausente: 404 SPOT_COMPOSED_DISABLED', () => {
    setEnv(undefined, 'spot');
    expectDisabled();
  });

  it('flag false: 404 SPOT_COMPOSED_DISABLED', () => {
    setEnv('false', 'spot');
    expectDisabled();
  });

  it('flag ligada com o spot fora de MC_FORMATS: 404 SPOT_COMPOSED_DISABLED', () => {
    setEnv('true', 'talking_art,offer_carousel,offer_piece');
    expectDisabled();
    setEnv('true', undefined);
    expectDisabled();
  });

  it('flag ligada e spot em MC_FORMATS: deixa passar', () => {
    setEnv('true', 'talking_art,spot');
    expect(guard.canActivate()).toBe(true);
  });

  it('flag mal escrita não abre o modo: o erro cita a variável', () => {
    setEnv('sim', 'spot');
    expect(() => guard.canActivate()).toThrow(/MC_SPOT_COMPOSED_ENABLED/);
  });
});
