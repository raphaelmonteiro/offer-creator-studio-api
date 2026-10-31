import { SpotController } from './spot.controller';
import { SpotService } from './services/spot.service';

describe('SpotController', () => {
  const service = {
    create: jest.fn().mockResolvedValue('criado'),
    list: jest.fn().mockResolvedValue('lista'),
    get: jest.fn().mockResolvedValue('spot'),
    getVersion: jest.fn().mockResolvedValue('versao'),
  };
  const controller = new SpotController(
    service as unknown as SpotService,
    {} as never,
    {} as never,
  );
  const user = { id: 'u1' };

  it('delega ao service sempre com o usuário do token (nunca do corpo)', async () => {
    await controller.create(user, { title: 't' } as never);
    await controller.list(user, { page: 1 });
    await controller.get(user, 'sid');
    await controller.version(user, 'sid', 2);
    expect(service.create).toHaveBeenCalledWith('u1', { title: 't' });
    expect(service.list).toHaveBeenCalledWith('u1', { page: 1 });
    expect(service.get).toHaveBeenCalledWith('u1', 'sid');
    expect(service.getVersion).toHaveBeenCalledWith('u1', 'sid', 2);
  });

  it('as rotas estão sob JwtAuthGuard e McEnabledGuard', () => {
    const guards = Reflect.getMetadata('__guards__', SpotController) as Array<{ name: string }>;
    expect(guards.map((g) => g.name)).toEqual(['JwtAuthGuard', 'McEnabledGuard']);
  });
});
