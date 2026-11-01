import { SpotRefundService } from './spot-refund.service';

type Row = Record<string, any>;

function setup(opts: { calls?: number; executionMeta?: Row; credits?: number } = {}) {
  const updates: Array<[string, Row]> = [];
  const execution = { id: 'e0', meta: { quoteId: 'q1', ...opts.executionMeta } };
  const manager = {
    findOneOrFail: async () => execution,
    findOneBy: async () => ({ id: 'q1', credits: opts.credits ?? 19 }),
    findOneByOrFail: async () => ({ id: 'v1', ownCredits: 20, accumulatedCredits: 25 }),
    update: jest.fn(async (e: { name: string }, _w: unknown, p: Row) => {
      updates.push([e.name, p]);
    }),
  };
  const dataSource = {
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
    query: jest.fn(async () => (opts.calls ? [{ '?column?': 1 }] : [])),
  };
  return { service: new SpotRefundService(dataSource as never), updates, dataSource };
}

const args = {
  versionId: 'v1',
  executions: [{ id: 'e0', meta: { quoteId: 'q1' } }],
  candidateIds: ['c0', 'c1'],
};

describe('SpotRefundService (D41, D46)', () => {
  it('sem linha de clipe no ledger: devolve os créditos COTADOS e marca a execução', async () => {
    const { service, updates } = setup();
    await expect(service.refundUnstartedRound(args)).resolves.toBe(19);
    expect(updates).toContainEqual(['McSpotVersion', { ownCredits: 1, accumulatedCredits: 6 }]);
    expect(updates).toContainEqual([
      'McSpotExecution',
      { meta: { quoteId: 'q1', refundedCredits: 19 } },
    ]);
  });

  it('já houve chamada paga (linha de clipe no ledger): nada é devolvido', async () => {
    const { service, updates } = setup({ calls: 1 });
    await expect(service.refundUnstartedRound(args)).resolves.toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('D46: o critério ignora linhas recusadas e de custo confirmado zero (quota, estúdio fora do ar)', async () => {
    const { service, dataSource } = setup();
    await service.refundUnstartedRound(args);
    const sql = (dataSource.query.mock.calls[0] as unknown as string[])[0];
    expect(sql).toContain(`"result" <> 'refused'`);
    expect(sql).toContain(`COALESCE("actualUsd", 1) > 0`);
  });

  it('R54: com o `manager` da transação de fechamento, o estorno usa ele e não abre outra', async () => {
    const { service, dataSource, updates } = setup();
    const own = jest.spyOn(dataSource, 'transaction');
    const manager = {
      findOneOrFail: async () => ({ id: 'e0', meta: { quoteId: 'q1' } }),
      findOneBy: async () => ({ id: 'q1', credits: 19 }),
      findOneByOrFail: async () => ({ id: 'v1', ownCredits: 20, accumulatedCredits: 25 }),
      update: jest.fn(async () => undefined),
    };
    await expect(
      service.refundUnstartedRound({ ...args, manager: manager as never }),
    ).resolves.toBe(19);
    expect(own).not.toHaveBeenCalled();
    expect(manager.update).toHaveBeenCalledTimes(2);
    expect(updates).toHaveLength(0);
  });

  it('reentrega do job não devolve duas vezes', async () => {
    const { service, updates } = setup({ executionMeta: { refundedCredits: 19 } });
    await expect(service.refundUnstartedRound(args)).resolves.toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('sem cotação ligada à execução: nada a devolver', async () => {
    const { service } = setup();
    await expect(
      service.refundUnstartedRound({ ...args, executions: [{ id: 'e0', meta: null }] }),
    ).resolves.toBe(0);
  });
});
