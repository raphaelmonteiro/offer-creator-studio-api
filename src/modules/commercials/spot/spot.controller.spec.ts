import { SpotController } from './spot.controller';
import { SpotService } from './services/spot.service';

describe('SpotController', () => {
  const service = {
    create: jest.fn().mockResolvedValue('criado'),
    list: jest.fn().mockResolvedValue('lista'),
    get: jest.fn().mockResolvedValue('spot'),
    getVersion: jest.fn().mockResolvedValue('versao'),
  };
  const quote = { quote: jest.fn().mockResolvedValue('cotacao') };
  const confirm = { confirm: jest.fn() };
  const controller = new SpotController(
    service as unknown as SpotService,
    {} as never,
    {} as never,
    quote as never,
    confirm as never,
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

  it('cotação delega com o usuário do token; confirm responde 202 e a repetição, 200', async () => {
    await controller.quote(user, 'sid', { operation: 'produce' });
    expect(quote.quote).toHaveBeenCalledWith('u1', 'sid', { operation: 'produce' });
    const res = { status: jest.fn() };
    confirm.confirm.mockResolvedValueOnce({ view: 'novo', replayed: false });
    await expect(
      controller.confirm(user, 'sid', { quoteId: 'q', expectedRevision: 2 }, res as never),
    ).resolves.toBe('novo');
    expect(res.status).not.toHaveBeenCalled();
    confirm.confirm.mockResolvedValueOnce({ view: 'igual', replayed: true });
    await controller.confirm(user, 'sid', { quoteId: 'q', expectedRevision: 2 }, res as never);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('as rotas estão sob JwtAuthGuard e McEnabledGuard', () => {
    const guards = Reflect.getMetadata('__guards__', SpotController) as Array<{ name: string }>;
    expect(guards.map((g) => g.name)).toEqual(['JwtAuthGuard', 'McEnabledGuard']);
  });
});
