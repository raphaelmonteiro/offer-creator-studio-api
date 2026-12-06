import { windowOf, SpotAssemblyJobService } from './spot-assembly-job.service';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { HEDRA_ASPECT_RATIOS } from '../domain/spot-hedra-aspect-ratios.testutil';

type Row = Record<string, any>;

/** A transação do estado: o `update` encadeado do `SpotStateService` que o teste não observa. */
const manager = {
  createQueryBuilder: () => {
    const qb: Record<string, unknown> = {};
    for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
    qb.execute = async () => ({ affected: 1 });
    return qb;
  },
};

function setup(
  opts: { status?: string; assemble?: jest.Mock; engineKey?: 'hedra_c3' | 'omnihuman_v2' } = {},
) {
  const version: Row = {
    id: 'v1',
    spotId: 's1',
    version: 2,
    status: opts.status ?? 'assembling',
    chosenCandidateId: 'c0',
    document: spotDocFixture(),
    compiled: compiledFixture(18_000),
  };
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: async () => ({ id: 's1', userId: 'u1' }) }],
    ['McSpotVersion', { findOneBy: async () => version }],
    [
      'McSpotCandidate',
      {
        findOneBy: async () => ({
          id: 'c0',
          engineKey: opts.engineKey ?? 'hedra_c3',
          assetId: 'clip-1',
          measured: { window: { scale: 0.97, dx: 3, dy: -2, score: 0.8 } },
        }),
      },
    ],
  ]);
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const assembly = { assemble: opts.assemble ?? jest.fn(async () => ({ id: 'final-1' })) };
  const moves: Row[] = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const service = new SpotAssemblyJobService(
    dataSource as never,
    assembly as never,
    state as never,
    { appendEvent: jest.fn() } as never,
    { notify: jest.fn() } as never,
  );
  return { service, assembly, moves };
}

const job = { spotId: 's1', versionId: 'v1' };

describe('SpotAssemblyJobService', () => {
  it('monta a tomada escolhida com a janela do ingest e fecha assembling → finalized com a entrega', async () => {
    const { service, assembly, moves } = setup();
    await service.run(job);
    expect(assembly.assemble).toHaveBeenCalledWith(
      expect.objectContaining({
        clipAssetId: 'clip-1',
        versionNumber: 2,
        window: { scale: 0.97, dx: 3, dy: -2 },
        engineAspectRatios: HEDRA_ASPECT_RATIOS,
      }),
    );
    expect(moves).toEqual([
      expect.objectContaining({
        from: 'assembling',
        to: 'finalized',
        patch: expect.objectContaining({ deliveredAssetId: 'final-1' }),
      }),
    ]);
  });

  it('motor sem lista de razões (omnihuman_v2): a montagem recebe engineAspectRatios nulo, a caixa do personagem usa a razão exata', async () => {
    const { service, assembly } = setup({ engineKey: 'omnihuman_v2' });
    await service.run(job);
    expect(assembly.assemble).toHaveBeenCalledWith(
      expect.objectContaining({ engineAspectRatios: null }),
    );
  });

  it('job repetido ou atrasado (versão fora de assembling) é no-op: nada é montado', async () => {
    const { service, assembly, moves } = setup({ status: 'finalized' });
    await service.run(job);
    expect(assembly.assemble).not.toHaveBeenCalled();
    expect(moves).toHaveLength(0);
  });

  it('falha de montagem vai a needs_attention com texto do catálogo, sem entrega', async () => {
    const { service, moves } = setup({ assemble: jest.fn().mockRejectedValue(new Error('boom')) });
    await service.run(job);
    expect(moves[0]).toMatchObject({ from: 'assembling', to: 'needs_attention' });
    expect(moves[0].patch.failure).toMatchObject({ code: 'compile_failed', stage: 'assemble' });
    expect(moves[0].patch.failure.message).not.toMatch(/boom/);
  });

  it('windowOf ignora janela ausente ou malformada', () => {
    expect(windowOf(null)).toBeUndefined();
    expect(windowOf({ window: { scale: 1 } })).toBeUndefined();
    expect(windowOf({ window: { scale: 1, dx: 0, dy: 0 } })).toEqual({ scale: 1, dx: 0, dy: 0 });
  });
});
