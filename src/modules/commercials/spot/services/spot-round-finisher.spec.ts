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
    { open: async () => false } as never,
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

describe('SpotRoundFinisher — a segunda tomada automática', () => {
  const first = {
    id: 'c0',
    versionId: 'v1',
    round: 0,
    idx: 0,
    status: 'ready',
    executionId: 'e0',
    vetoes: [] as string[],
  };
  const lost = {
    id: 'c1',
    versionId: 'v1',
    round: 0,
    idx: 1,
    status: 'failed',
    failure: { code: 'provider_transient', message: 'y', action: 'refazer' },
    executionId: 'e1',
    vetoes: [] as string[],
  };

  function setupRound(rows: Row[], opts: { opens?: boolean; retakeCredits?: number } = {}) {
    const executions: Row[] = [
      { id: 'e0', meta: { quoteId: 'q1' } },
      { id: 'e1', meta: { quoteId: 'q1', retakeCredits: opts.retakeCredits } },
    ];
    const dataSource = {
      getRepository: (entity: { name: string }) => ({
        findBy: async () => (entity.name === 'McSpotCandidate' ? rows : []),
        findOneBy: async (where: Row) => executions.find((execution) => execution.id === where.id),
      }),
      transaction: (fn: (m: unknown) => unknown) => fn({}),
    };
    const state = { move: jest.fn(async (_m: unknown, _mv: Row) => true) };
    const refunds = { refundUnstartedRound: jest.fn(async (_args: Row) => 0) };
    const retakes = { open: jest.fn(async () => opts.opens ?? false) };
    const finisher = new SpotRoundFinisher(
      dataSource as never,
      state as never,
      refunds as never,
      {} as never,
      {} as never,
      {} as never,
      retakes as never,
    );
    return {
      finish: () => finisher.finish({ id: 'v1', spotId: 's1' } as never, 0),
      state,
      refunds,
    };
  }

  it('com a segunda a caminho, a rodada continua aberta: nada muda de estado nem é estornado', async () => {
    const { finish, state, refunds } = setupRound([first], { opens: true });
    await finish();
    expect(state.move).not.toHaveBeenCalled();
    expect(refunds.refundUnstartedRound).not.toHaveBeenCalled();
  });

  it('a segunda falhou: vai para avaliação com a primeira e estorna só a segunda', async () => {
    const { finish, state, refunds } = setupRound([first, lost], { retakeCredits: 14 });
    await finish();
    expect(state.move.mock.calls[0][1]).toMatchObject({ from: 'generating', to: 'in_review' });
    expect(refunds.refundUnstartedRound).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateIds: ['c1'],
        executions: [{ id: 'e1', meta: { quoteId: 'q1', retakeCredits: 14 } }],
      }),
    );
  });

  it('tomada falha sem cobrança própria (rodada antiga de duas): nada é estornado com uma pronta', async () => {
    const { finish, refunds } = setupRound([first, lost]);
    await finish();
    expect(refunds.refundUnstartedRound).not.toHaveBeenCalled();
  });
});
