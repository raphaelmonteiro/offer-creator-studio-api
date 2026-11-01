import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotOperationsService } from './spot-operations.service';

type Row = Record<string, any>;

const NEW_REGION = { x: 0, y: 0.592, w: 0.54, h: 0.408 };

function setup(
  opts: { quoteParams?: Row; chosen?: Row | null; claim?: number; revision?: number } = {},
) {
  const spot = { id: 's1', userId: 'u1', revision: opts.revision ?? 4, currentVersionId: 'v1' };
  const version = {
    id: 'v1',
    version: 1,
    schemaVersion: 1,
    status: 'finalized',
    compiled: compiledFixture(18_000),
    compileHash: 'ch',
    accumulatedCredits: 21,
    chosenCandidateId: 'c0',
  };
  const chosen =
    opts.chosen === null
      ? null
      : {
          id: 'c0',
          engineKey: 'hedra_c3',
          engineModel: 'hedra-character-3',
          assetId: 'clip-1',
          variant: 'apresenta/v0',
          measured: { durationMs: 18_000, window: { scale: 0.98, dx: 10, dy: -4 } },
          framing: { ok: true, bbox: { x: 0.2, y: 0.2, w: 0.5, h: 0.7 }, score: 0.9 },
          inspection: { status: 'ok', notes: [] },
          ...opts.chosen,
        };
  const saved: Array<[string, Row]> = [];
  const updates: Array<[string, unknown, Row]> = [];
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => ({ affected: opts.claim ?? 1 });
      return qb;
    },
    findOneOrFail: async () => spot,
    create: (e: { name: string }, row: Row) => ({ __e: e.name, ...row }),
    save: jest.fn(async (row: Row) => {
      saved.push([row.__e, row]);
      return { ...row, id: row.id ?? 'copy-1' };
    }),
    update: jest.fn(async (e: { name: string }, w: unknown, p: Row) => {
      updates.push([e.name, w, p]);
    }),
  };
  const dataSource = {
    getRepository: () => ({ findOneBy: async () => chosen }),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const moves: Row[] = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const queue = { publish: jest.fn() };
  const service = new SpotOperationsService(dataSource as never, state as never, queue as never);
  const ctx = {
    spot,
    version,
    document: spotDocFixture(),
    quote: {
      id: 'q1',
      operation: 'set_region',
      credits: 0,
      params: { region: NEW_REGION, ...opts.quoteParams },
    },
    dto: { quoteId: 'q1', expectedRevision: 4 },
  } as never;
  return { service, ctx, saved, updates, moves, queue };
}

const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({
      status: e.status,
      code: e.response?.code ?? e.code,
      reason: e.response?.details?.reason ?? e.details?.reason,
    }),
  );

describe('SpotOperationsService.setRegion (D40)', () => {
  it('cria a versão N+1 com 0 crédito, copia a tomada escolhida (mesmo arquivo) e só remonta', async () => {
    const { service, ctx, saved, moves, queue, updates } = setup();
    await expect(service.setRegion(ctx)).resolves.toBe(true);
    const version = saved.find(([e]) => e === 'McSpotVersion')![1];
    expect(version).toMatchObject({
      version: 2,
      origin: 'set_region',
      status: 'approved',
      ownCredits: 0,
      accumulatedCredits: 21,
      rounds: 1,
      compileHash: 'ch',
      document: { region: NEW_REGION },
    });
    const copy = saved.find(([e]) => e === 'McSpotCandidate')![1];
    expect(copy).toMatchObject({
      round: 0,
      idx: 0,
      assetId: 'clip-1',
      chosen: true,
      status: 'ready',
      measured: { inherited: true, inheritedFrom: 'c0', durationMs: 18_000 },
    });
    expect(copy.measured.window.scale).toBe(0.98);
    expect(updates).toContainEqual(['McSpot', { id: 's1' }, { currentVersionId: version.id }]);
    expect(moves).toEqual([expect.objectContaining({ from: 'approved', to: 'assembling' })]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.render',
      expect.objectContaining({ type: 'spot_assemble' }),
      expect.anything(),
    );
    // nenhuma chamada ao motor: nada de job de clipe
    expect(queue.publish).not.toHaveBeenCalledWith('mc.spot', expect.anything(), expect.anything());
  });

  it('região sobre um bloco coberto: 422 SPOT_REGION_INVALID e nada é criado', async () => {
    const covered = {
      id: 'price',
      kind: 'price',
      box: { x: 0.1, y: 0.7, w: 0.2, h: 0.1 },
      offerBeatId: null,
      layer: { source: 'art_pixels' },
    };
    const { service, ctx, saved } = setup();
    (ctx as Row).document = spotDocFixture({
      coverage: { status: 'confirmed', source: 'operator', regions: [covered] },
      region: { x: 0.5, y: 0.66, w: 0.45, h: 0.34 },
    });
    (ctx as Row).quote.params = { region: { x: 0.05, y: 0.62, w: 0.5, h: 0.378 } };
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_REGION_INVALID',
    });
    expect(saved).toHaveLength(0);
  });

  it('art_as_is: janela menor que a inicial: 422 CHARACTER_UNCOVERED e nada é criado (B7)', async () => {
    const { service, ctx, saved } = setup({
      quoteParams: { region: { x: 0, y: 0.7, w: 0.4, h: 0.3 } },
    });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_REGION_INVALID',
      reason: 'CHARACTER_UNCOVERED',
    });
    expect(saved).toHaveLength(0);
  });

  it('proporção diferente: 422 SPOT_REGION_ASPECT_CHANGED', async () => {
    const { service, ctx } = setup({ quoteParams: { region: { x: 0, y: 0.5, w: 0.45, h: 0.5 } } });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_REGION_ASPECT_CHANGED',
    });
  });

  it('a tomada ficaria cortada na região nova (movimento encosta no topo): 422 SPOT_CLIP_CROPPED', async () => {
    const { service, ctx, saved } = setup({
      chosen: { framing: { ok: true, bbox: { x: 0.2, y: 0, w: 0.5, h: 0.6 }, score: 0.9 } },
    });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_CLIP_CROPPED',
      reason: 'CROPPED_EDGE',
    });
    expect(saved).toHaveLength(0);
  });

  it('versão sem tomada escolhida: 409 SPOT_INVALID_STATE', async () => {
    const { service, ctx } = setup({ chosen: null });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
  });

  it('perdeu a corrida da cotação: devolve false e não cria nada; revisão velha: 409', async () => {
    const lost = setup({ claim: 0 });
    await expect(lost.service.setRegion(lost.ctx)).resolves.toBe(false);
    expect(lost.saved).toHaveLength(0);
    const stale = setup({ revision: 5 });
    expect(await fail(stale.service.setRegion(stale.ctx))).toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(stale.saved).toHaveLength(0);
  });
});
