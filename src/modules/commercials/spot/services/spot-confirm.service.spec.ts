import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { SpotRoundOpener } from './spot-round-opener';
import { SpotConfirmService } from './spot-confirm.service';

process.env.MC_FORMATS = 'spot';
process.env.MC_PIPELINE_PROVIDER = 'mock';

interface Opts {
  quote?: Record<string, unknown> | null;
  spot?: Record<string, unknown>;
  version?: Record<string, unknown>;
  claimAffected?: number;
  moveWins?: boolean;
  spentUsd?: number;
}

function setup(opts: Opts = {}) {
  const spot = {
    id: 's1',
    userId: 'u1',
    tier: 'economico',
    revision: 4,
    currentVersionId: 'v1',
    ...opts.spot,
  };
  const version = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: 'compiled',
    rounds: 0,
    ownCredits: 1,
    accumulatedCredits: 1,
    compileHash: 'ch',
    document: spotDocFixture(),
    compiled: compiledFixture(18_181),
    ...opts.version,
  };
  const quote =
    opts.quote === null
      ? null
      : {
          id: 'q1',
          spotId: 's1',
          userId: 'u1',
          baseVersionId: 'v1',
          operation: 'produce',
          credits: 19,
          expectedRevision: 4,
          blocked: null,
          confirmedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          ...opts.quote,
        };
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: jest.fn().mockResolvedValue(spot) }],
    ['McSpotVersion', { findOneBy: jest.fn().mockResolvedValue(version) }],
    ['McSpotQuote', { findOneBy: jest.fn().mockResolvedValue(quote) }],
  ]);
  const saved: Array<{ entity: string; row: Record<string, any> }> = [];
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => ({ affected: opts.claimAffected ?? 1 });
      return qb;
    },
    create: (entity: { name: string }, row: Record<string, unknown>) => ({
      __e: entity.name,
      ...row,
    }),
    save: jest.fn(async (row: Record<string, any>) => {
      const saved1 = { id: `${row.__e}-${saved.length + 1}`, ...row };
      saved.push({ entity: row.__e, row: saved1 });
      return saved1;
    }),
    update: jest.fn(),
  };
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const state = { move: jest.fn(async () => opts.moveWins ?? true) };
  const queue = { publish: jest.fn() };
  const views = { load: jest.fn(async () => ({ id: 's1' })) };
  const ledger = { versionSpentUsd: jest.fn().mockResolvedValue(opts.spentUsd ?? 0) };
  const resolver = { resolve: jest.fn() } as unknown as SpotClipProviderResolver;
  const regions = { setRegion: jest.fn(async () => true) };
  const speech = { confirm: jest.fn(async () => true) };
  const service = new SpotConfirmService(
    dataSource as never,
    state as never,
    new SpotRoundOpener(queue as never),
    views as never,
    ledger as never,
    resolver,
    regions as never,
    speech as never,
  );
  return { service, state, queue, saved, manager, resolver, regions, speech };
}

const dto = { quoteId: 'q1', expectedRevision: 4 };
const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code }),
  );

describe('SpotConfirmService', () => {
  it('produce: cobra os créditos COTADOS, abre 2 candidatos + 2 execuções e enfileira o worker', async () => {
    const { service, state, queue, saved } = setup();
    const result = await service.confirm('u1', 's1', dto);
    expect(result.replayed).toBe(false);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'compiled',
        to: 'generating',
        expectedRevision: 4,
        patch: expect.objectContaining({ rounds: 1, ownCredits: 20, accumulatedCredits: 20 }),
      }),
    );
    const candidates = saved.filter((s) => s.entity === 'McSpotCandidate').map((s) => s.row);
    expect(candidates.map((c) => [c.round, c.idx, c.variant, c.status ?? 'pending'])).toEqual([
      [0, 0, 'apresenta/v0', 'pending'],
      [0, 1, 'apresenta/v1', 'pending'],
    ]);
    expect(saved.filter((s) => s.entity === 'McSpotExecution')).toHaveLength(2);
    expect(queue.publish).toHaveBeenCalledTimes(1);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      { kind: 'clip', spotId: 's1', versionId: 'v1', round: 0 },
      expect.objectContaining({ singletonKey: 'spot-clip:v1:0' }),
    );
  });

  it('gerar outro: a rodada nova é a de número `rounds` e a versão fica em generating', async () => {
    const { service, queue, state } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'rejected', rounds: 1 },
    });
    await service.confirm('u1', 's1', dto);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ from: 'rejected', patch: expect.objectContaining({ rounds: 2 }) }),
    );
    expect(queue.publish.mock.calls[0][1]).toMatchObject({ round: 1 });
  });

  it('repetição do mesmo quoteId: devolve o estado atual (replayed), sem gastar nem enfileirar', async () => {
    const { service, state, queue } = setup({ quote: { confirmedAt: new Date() } });
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
    expect(state.move).not.toHaveBeenCalled();
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('corrida: se outra confirmação ganhou o CAS da cotação, esta devolve o replay sem cobrar', async () => {
    const { service, state, queue } = setup({ claimAffected: 0 });
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
    expect(state.move).not.toHaveBeenCalled();
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('revisão velha (corpo ou cotação): 409 REVISION_CONFLICT, nada cobrado', async () => {
    const stale = setup({ spot: { revision: 5 } });
    expect(await fail(stale.service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    const body = setup();
    expect(await fail(body.service.confirm('u1', 's1', { ...dto, expectedRevision: 3 }))).toEqual({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(stale.state.move).not.toHaveBeenCalled();
    expect(stale.queue.publish).not.toHaveBeenCalled();
  });

  it('cotação inexistente 404, vencida 409, bloqueada pelo teto 422', async () => {
    expect(await fail(setup({ quote: null }).service.confirm('u1', 's1', dto))).toEqual({
      status: 404,
      code: 'SPOT_QUOTE_NOT_FOUND',
    });
    expect(
      await fail(
        setup({ quote: { expiresAt: new Date(Date.now() - 1) } }).service.confirm('u1', 's1', dto),
      ),
    ).toEqual({ status: 409, code: 'SPOT_QUOTE_EXPIRED' });
    const blocked = setup({
      quote: { blocked: { code: 'SPOT_TIER_CEILING_EXCEEDED', message: 'm' } },
    });
    expect(await fail(blocked.service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_TIER_CEILING_EXCEEDED',
    });
    expect(blocked.queue.publish).not.toHaveBeenCalled();
  });

  it('gerar outro numa versão finalizada: rodada nova, a entrega e as tomadas anteriores seguem valendo', async () => {
    const { service, state, saved } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'finalized', rounds: 2, ownCredits: 20, accumulatedCredits: 20 },
    });
    await service.confirm('u1', 's1', dto);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'finalized',
        to: 'generating',
        patch: expect.objectContaining({ rounds: 3, ownCredits: 39 }),
      }),
    );
    // só as 2 tomadas novas (rodada 2) são criadas; nada das rodadas anteriores é regravado
    const candidates = saved.filter((s) => s.entity === 'McSpotCandidate').map((s) => s.row);
    expect(candidates.map((c) => [c.round, c.idx])).toEqual([
      [2, 0],
      [2, 1],
    ]);
  });

  it('gerar outro com uma rodada em andamento: 409 SPOT_INVALID_STATE, nunca duas rodadas simultâneas', async () => {
    const { service, queue } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'generating', rounds: 1 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('o 3º gerar outro é refeito no confirm (422), mesmo com cotação antiga', async () => {
    const { service, queue } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'in_review', rounds: 3 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_VERSION_CAP_REACHED',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('versão que mudou de estado entre a cotação e o confirm: 409 SPOT_INVALID_STATE e nada gravado', async () => {
    const { service, queue } = setup({ moveWins: false });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('set_preset segue sem confirmação: 422 SPOT_OPERATION_NOT_AVAILABLE, nada cobrado', async () => {
    const { service, state } = setup({
      quote: { operation: 'set_preset' },
      version: { status: 'finalized', rounds: 1 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_OPERATION_NOT_AVAILABLE',
    });
    expect(state.move).not.toHaveBeenCalled();
  });

  it('set_region delega ao serviço de região (0 crédito); update_offer e edit_script, ao de fala', async () => {
    const finalized = { status: 'finalized', rounds: 1 };
    const region = setup({ quote: { operation: 'set_region' }, version: finalized });
    await region.service.confirm('u1', 's1', dto);
    expect(region.regions.setRegion).toHaveBeenCalledTimes(1);
    expect(region.speech.confirm).not.toHaveBeenCalled();
    for (const operation of ['update_offer', 'edit_script']) {
      const speech = setup({ quote: { operation }, version: finalized });
      const result = await speech.service.confirm('u1', 's1', dto);
      expect(result.replayed).toBe(false);
      expect(speech.speech.confirm).toHaveBeenCalledTimes(1);
      expect(speech.queue.publish).not.toHaveBeenCalled();
    }
  });

  it('operação N+1 numa versão que ainda não terminou: 409 SPOT_INVALID_STATE, nada delegado', async () => {
    const { service, regions, speech } = setup({ quote: { operation: 'update_offer' } });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    expect(regions.setRegion).not.toHaveBeenCalled();
    expect(speech.confirm).not.toHaveBeenCalled();
  });

  it('operação N+1 que perdeu a corrida do CAS da cotação devolve o replay', async () => {
    const { service, speech } = setup({
      quote: { operation: 'edit_script' },
      version: { status: 'finalized', rounds: 1 },
    });
    speech.confirm.mockResolvedValueOnce(false);
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
  });

  it('motor sem adapter (H3): recusa antes de cobrar', async () => {
    const { service, resolver, state } = setup();
    (resolver.resolve as jest.Mock).mockImplementation(() => {
      const { SpotPlanError } = jest.requireActual('../domain/spot-planner');
      throw new SpotPlanError('SPOT_TIER_UNAVAILABLE', 'sem motor');
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_TIER_UNAVAILABLE',
    });
    expect(state.move).not.toHaveBeenCalled();
  });
});
