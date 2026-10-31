import { BibleController } from './bible.controller';
import { SpotBibleMasterViewService } from './services/spot-bible-master-view.service';
import { SpotBibleService } from './services/spot-bible.service';

describe('BibleController', () => {
  const service = {
    create: jest.fn(),
    get: jest.fn().mockResolvedValue('view'),
    patch: jest.fn().mockResolvedValue('p'),
    startMasterView: jest.fn().mockResolvedValue('m'),
    chooseMasterView: jest.fn().mockResolvedValue('c'),
    approve: jest.fn().mockResolvedValue('a'),
    getVersion: jest.fn().mockResolvedValue('v'),
  };
  const controller = new BibleController(
    service as unknown as SpotBibleService,
    service as unknown as SpotBibleMasterViewService,
  );
  const user = { id: 'u1' };

  it('POST devolve 201 quando cria e 200 quando já existe', async () => {
    const res = { status: jest.fn() };
    service.create.mockResolvedValueOnce({ created: true, view: 'v1' });
    expect(await controller.create(user, 'k', res as never)).toBe('v1');
    expect(res.status).toHaveBeenLastCalledWith(201);
    service.create.mockResolvedValueOnce({ created: false, view: 'v1' });
    await controller.create(user, 'k', res as never);
    expect(res.status).toHaveBeenLastCalledWith(200);
  });

  it('delega com o usuário do token', async () => {
    await controller.get(user, 'k');
    await controller.patch(user, 'k', { expectedRevision: 1 } as never);
    await controller.masterView(user, 'k', {});
    await controller.choose(user, 'k', 'c1', { expectedRevision: 1 });
    await controller.approve(user, 'k', { expectedRevision: 1 });
    await controller.version(user, 'k', 2);
    expect(service.get).toHaveBeenCalledWith('u1', 'k');
    expect(service.chooseMasterView).toHaveBeenCalledWith('u1', 'k', 'c1', { expectedRevision: 1 });
    expect(service.getVersion).toHaveBeenCalledWith('u1', 'k', 2);
  });

  it('JwtAuthGuard e McEnabledGuard; master-view responde 202', () => {
    const guards = Reflect.getMetadata('__guards__', BibleController) as Array<{ name: string }>;
    expect(guards.map((g) => g.name)).toEqual(['JwtAuthGuard', 'McEnabledGuard']);
    expect(Reflect.getMetadata('__httpCode__', BibleController.prototype.masterView)).toBe(202);
  });
});
