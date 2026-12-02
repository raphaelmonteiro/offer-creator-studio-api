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
  const review = {
    setVetoes: jest.fn().mockResolvedValue('versao'),
    choose: jest.fn(),
  };
  const lifecycle = { retry: jest.fn(), cancel: jest.fn() };
  const coverage = { detect: jest.fn().mockResolvedValue({ regions: [], model: 'mock' }) };
  const controller = new SpotController(
    service as unknown as SpotService,
    {} as never,
    {} as never,
    quote as never,
    confirm as never,
    review as never,
    lifecycle as never,
    coverage as never,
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
    confirm.confirm.mockResolvedValueOnce({ view: { id: 'novo' }, replayed: false });
    await expect(
      controller.confirm(user, 'sid', { quoteId: 'q', expectedRevision: 2 }, res as never),
    ).resolves.toEqual({ id: 'novo' });
    expect(res.status).not.toHaveBeenCalled();
    confirm.confirm.mockResolvedValueOnce({ view: { id: 'igual' }, replayed: true });
    await expect(
      controller.confirm(user, 'sid', { quoteId: 'q', expectedRevision: 2 }, res as never),
    ).resolves.toEqual({ id: 'igual', replayed: true });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('veto, escolha, retry e cancel delegam com o usuário do token; repetição responde 200', async () => {
    await controller.vetoes(user, 'sid', 1, 'cid', { vetoes: ['invented_text'] });
    expect(review.setVetoes).toHaveBeenCalledWith(
      'u1',
      { spotId: 'sid', version: 1, candidateId: 'cid' },
      {
        vetoes: ['invented_text'],
      },
    );
    const res = { status: jest.fn() };
    review.choose.mockResolvedValueOnce({ view: 'v', replayed: true });
    await controller.choose(
      user,
      'sid',
      1,
      { candidateId: 'c', expectedRevision: 2 },
      res as never,
    );
    expect(res.status).toHaveBeenCalledWith(200);
    lifecycle.retry.mockResolvedValueOnce({ view: 'r', replayed: false });
    await expect(
      controller.retry(user, 'sid', 1, { expectedRevision: 3 }, res as never),
    ).resolves.toBe('r');
    expect(lifecycle.retry).toHaveBeenCalledWith('u1', 'sid', 3);
    lifecycle.cancel.mockResolvedValueOnce({ view: 'c', replayed: false });
    await expect(controller.cancel(user, 'sid', { expectedRevision: 3 })).resolves.toBe('c');
  });

  it('coverage/detect delega com o usuário do token', async () => {
    await expect(controller.detectCoverage(user, 'sid')).resolves.toEqual({
      regions: [],
      model: 'mock',
    });
    expect(coverage.detect).toHaveBeenCalledWith('u1', 'sid');
  });

  it('as rotas estão sob JwtAuthGuard e McEnabledGuard', () => {
    const guards = Reflect.getMetadata('__guards__', SpotController) as Array<{ name: string }>;
    expect(guards.map((g) => g.name)).toEqual(['JwtAuthGuard', 'McEnabledGuard']);
  });
});
