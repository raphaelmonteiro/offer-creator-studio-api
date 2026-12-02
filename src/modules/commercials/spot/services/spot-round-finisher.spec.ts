import { SpotRoundFinisher } from './spot-round-finisher';

type Row = Record<string, any>;

function setup(failure: Row, opts: { resettable?: boolean } = {}) {
  const rows: Row[] = [
    { id: 'c0', versionId: 'v1', round: 1, idx: 0, status: 'failed', failure, executionId: 'e0' },
  ];
  const moves: Row[] = [];
  const dataSource = {
    getRepository: () => ({
      findBy: async (where: Row) => (where.versionId ? rows : []),
      findOneBy: async () => ({ id: 'e0', meta: {} }),
    }),
    // findResettableTakes: a tomada é elegível quando `resettable` (sem job, sem envio, sem ledger)
    query: async () => [],
    transaction: (fn: (m: unknown) => unknown) => fn({}),
  };
  if (!opts.resettable) rows[0].providerRequestId = 'job-1';
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const refunds = { refundUnstartedRound: jest.fn() };
  const finisher = new SpotRoundFinisher(
    dataSource as never,
    state as never,
    refunds as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const version = { id: 'v1', spotId: 's1' };
  return { finisher, version, moves };
}

const policy = { code: 'content_policy', message: 'x', action: 'ajustar_cena' };
const transient = { code: 'provider_transient', message: 'y', action: 'refazer' };

describe('SpotRoundFinisher — falha da rodada (R68, R69)', () => {
  it('R69: grava stage "clips" na falha da rodada', async () => {
    const { finisher, version, moves } = setup(transient, { resettable: true });
    await finisher.finish(version as never, 1);
    expect(moves[0]).toMatchObject({ from: 'generating', to: 'needs_attention' });
    expect(moves[0].patch.failure).toMatchObject({ stage: 'clips', retryAvailable: true });
  });

  it('R68: clipe recusado por conteúdo (ajustar_cena) não é repetido, mesmo com tomada elegível', async () => {
    const { finisher, version, moves } = setup(policy, { resettable: true });
    await finisher.finish(version as never, 1);
    expect(moves[0].patch.failure).toMatchObject({
      action: 'ajustar_cena',
      retryAvailable: false,
      stage: 'clips',
    });
  });

  it('sem tomada elegível: retryAvailable false', async () => {
    const { finisher, version, moves } = setup(transient, { resettable: false });
    await finisher.finish(version as never, 1);
    expect(moves[0].patch.failure).toMatchObject({ retryAvailable: false });
  });
});
