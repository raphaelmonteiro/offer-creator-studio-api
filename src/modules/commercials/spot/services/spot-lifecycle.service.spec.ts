import { compiledFixture } from './spot-ops.fixture';
import { SpotLifecycleService } from './spot-lifecycle.service';

process.env.MC_FORMATS = 'spot';

type Row = Record<string, any>;

function setup(
  opts: {
    status?: string;
    version?: Row;
    candidates?: Row[];
    executionMeta?: Row;
    clipCalls?: number;
    refunded?: number;
  } = {},
) {
  const spot = { id: 's1', userId: 'u1', revision: 9, currentVersionId: 'v1' };
  const version: Row = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    rounds: 1,
    status: opts.status ?? 'needs_attention',
    compiled: compiledFixture(18_000),
    chosenCandidateId: null,
    ...opts.version,
  };
  const candidates: Row[] = opts.candidates ?? [
    {
      id: 'c0',
      round: 0,
      status: 'failed',
      providerRequestId: null,
      engineKey: 'hedra_c3',
      executionId: 'e0',
    },
  ];
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: async () => spot }],
    ['McSpotVersion', { findOneBy: async () => version }],
    [
      'McSpotCandidate',
      {
        findBy: async (w: Row) =>
          candidates.filter(
            (c) => (!w.status || c.status === w.status) && (w.round == null || c.round === w.round),
          ),
      },
    ],
    ['McSpotExecution', { findOneBy: async () => ({ id: 'e0', meta: opts.executionMeta ?? {} }) }],
  ]);
  const updates: Array<[string, unknown, Row]> = [];
  const manager = {
    find: jest.fn(async () =>
      opts.refunded ? [{ id: 'e0', meta: { refundedCredits: opts.refunded, quoteId: 'q' } }] : [],
    ),
    findOneByOrFail: jest.fn(async () => ({ id: 'v1', ownCredits: 0, accumulatedCredits: 4 })),
    update: jest.fn(async (e: { name: string }, w: unknown, p: Row) => {
      updates.push([e.name, w, p]);
    }),
  };
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
    query: jest.fn(async () =>
      Array.from({ length: opts.clipCalls ?? 0 }, () => ({ '?column?': 1 })),
    ),
  };
  const moves: Row[] = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const queue = { publish: jest.fn() };
  const provider = { cancel: jest.fn(async () => true), submit: jest.fn() };
  const service = new SpotLifecycleService(
    dataSource as never,
    state as never,
    queue as never,
    { load: jest.fn(async () => ({ id: 's1' })) } as never,
    { resolve: jest.fn(() => provider) } as never,
  );
  return { service, moves, queue, updates, provider, candidates, dataSource };
}

const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code }),
  );

describe('SpotLifecycleService.retry', () => {
  it('só em needs_attention (409 nos demais)', async () => {
    const { service } = setup({ status: 'in_review' });
    expect(await fail(service.retry('u1', 's1', 9))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
  });

  it('sem roteiro compilado: reenfileira a fala (cache por hash, sem novo custo)', async () => {
    const { service, moves, queue } = setup({ version: { compiled: null } });
    await service.retry('u1', 's1', 9);
    expect(moves[0]).toMatchObject({
      from: 'needs_attention',
      to: 'compiling',
      expectedRevision: 9,
    });
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      expect.objectContaining({ kind: 'compile' }),
      expect.anything(),
    );
  });

  it('tomada que nunca saiu do estúdio: volta a pending com tentativa nova e o job de clipes sai', async () => {
    const { service, moves, queue, updates } = setup();
    await service.retry('u1', 's1', 9);
    expect(moves[0]).toMatchObject({ to: 'generating' });
    expect(updates).toContainEqual([
      'McSpotCandidate',
      { id: 'c0' },
      { status: 'pending', failure: null },
    ]);
    const exec = updates.find(([e]) => e === 'McSpotExecution')!;
    // `startedAt` zerado: o prazo do estúdio conta da tentativa nova, não da primeira
    expect(exec[2]).toMatchObject({ status: 'queued', startedAt: null, finishedAt: null });
    expect(typeof exec[2].attempt).toBe('function');
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      { kind: 'clip', spotId: 's1', versionId: 'v1', round: 0 },
      expect.anything(),
    );
  });

  it('D46: retry de rodada estornada devolve o crédito à versão (a cobrança volta com o gasto)', async () => {
    const { service, updates } = setup({ refunded: 19 });
    await service.retry('u1', 's1', 9);
    expect(updates).toContainEqual([
      'McSpotVersion',
      { id: 'v1' },
      { ownCredits: 19, accumulatedCredits: 23 },
    ]);
    expect(updates).toContainEqual(['McSpotExecution', { id: 'e0' }, { meta: { quoteId: 'q' } }]);
  });

  it('tomada paga e reprovada (tem id de job) NÃO é regravada: sem alvo, 422', async () => {
    const { service, queue } = setup({
      candidates: [
        {
          id: 'c0',
          round: 0,
          status: 'failed',
          providerRequestId: 'job-1',
          engineKey: 'hedra_c3',
          executionId: 'e0',
        },
      ],
    });
    expect(await fail(service.retry('u1', 's1', 9))).toEqual({
      status: 422,
      code: 'SPOT_RETRY_NOT_AVAILABLE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it.each([['omnihuman_v2'], ['hedra_c3']])(
    'submit que pode ter saído (%s): nunca reenfileira nem reenvia, 422',
    async (engineKey) => {
      const { service, queue, provider } = setup({
        candidates: [
          {
            id: 'c0',
            round: 0,
            status: 'failed',
            providerRequestId: null,
            engineKey,
            executionId: 'e0',
          },
        ],
        executionMeta: { submitted: true },
      });
      expect(await fail(service.retry('u1', 's1', 9))).toEqual({
        status: 422,
        code: 'SPOT_RETRY_NOT_AVAILABLE',
      });
      expect(queue.publish).not.toHaveBeenCalled();
      expect(provider.submit).not.toHaveBeenCalled();
    },
  );

  it('linha clip no ledger (envio registrado) sem marca no meta: 422, nada reenfileirado', async () => {
    const { service, queue } = setup({ clipCalls: 1 });
    expect(await fail(service.retry('u1', 's1', 9))).toEqual({
      status: 422,
      code: 'SPOT_RETRY_NOT_AVAILABLE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('a consulta ao ledger ignora recusa antes do envio (result refused)', async () => {
    const { service, dataSource } = setup();
    await service.retry('u1', 's1', 9);
    expect(dataSource.query).toHaveBeenCalledWith(expect.stringContaining(`<> 'refused'`), ['c0']);
  });

  it('falha da montagem (tomada escolhida, nenhuma a regravar): reenfileira a montagem', async () => {
    const { service, moves, queue } = setup({
      version: { chosenCandidateId: 'c9' },
      candidates: [],
    });
    await service.retry('u1', 's1', 9);
    expect(moves[0]).toMatchObject({ to: 'assembling' });
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.render',
      expect.objectContaining({ type: 'spot_assemble' }),
      expect.anything(),
    );
  });
});

describe('SpotLifecycleService.retry: alvo por origem da falha (D50)', () => {
  const noTake = { candidates: [] as Row[] };

  it('geração falha após generate_another, só com tomada possivelmente enviada: 422, sem remontar a escolhida antiga', async () => {
    const { service, queue } = setup({
      clipCalls: 1,
      version: { chosenCandidateId: 'c-old', failure: { stage: 'clips', retryAvailable: false } },
    });
    expect(await fail(service.retry('u1', 's1', 9))).toEqual({
      status: 422,
      code: 'SPOT_RETRY_NOT_AVAILABLE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('geração falha com tomada reenfileirável e escolhida antiga: reenfileira os clipes (retryAvailable true, 202)', async () => {
    const { service, moves } = setup({
      version: { chosenCandidateId: 'c-old', failure: { stage: 'clips', retryAvailable: true } },
    });
    await service.retry('u1', 's1', 9);
    expect(moves[0]).toMatchObject({ to: 'generating' });
  });

  it('falha da montagem da própria versão: remonta a escolhida, mesmo com tomada falha na rodada', async () => {
    const { service, moves } = setup({
      version: { chosenCandidateId: 'c9', failure: { stage: 'assemble' } },
    });
    await service.retry('u1', 's1', 9);
    expect(moves[0]).toMatchObject({ to: 'assembling' });
  });

  it('ajustar_cena: o retry responde 422 (o operador edita o roteiro)', async () => {
    const { service, queue } = setup({
      ...noTake,
      version: { compiled: null, failure: { action: 'ajustar_cena' } },
    });
    expect(await fail(service.retry('u1', 's1', 9))).toEqual({
      status: 422,
      code: 'SPOT_RETRY_NOT_AVAILABLE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });
});

describe('SpotLifecycleService.cancel', () => {
  it('cancela e pede o cancelamento das tomadas em voo ao estúdio (melhor esforço)', async () => {
    const { service, moves, provider } = setup({
      status: 'generating',
      candidates: [
        {
          id: 'c0',
          round: 0,
          status: 'generating',
          providerRequestId: 'job-1',
          engineKey: 'omnihuman_v2',
        },
      ],
    });
    await service.cancel('u1', 's1', 9);
    expect(moves[0]).toMatchObject({ from: 'generating', to: 'canceled', expectedRevision: 9 });
    expect(provider.cancel).toHaveBeenCalledWith({ requestId: 'job-1' });
  });

  it('finalizado não cancela (409); já cancelado devolve o estado (200, sem mover)', async () => {
    expect(await fail(setup({ status: 'finalized' }).service.cancel('u1', 's1', 9))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    const done = setup({ status: 'canceled' });
    const result = await done.service.cancel('u1', 's1', 9);
    expect(result.replayed).toBe(true);
    expect(done.moves).toHaveLength(0);
  });
});
