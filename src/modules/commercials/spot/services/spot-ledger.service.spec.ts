import { SpotLedgerService, updatedRowCount } from './spot-ledger.service';
import { settleCost } from '../domain/spot-ledger-rules';

function setup(queryResults: unknown[][]) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const manager = {
    increment: jest.fn(async () => undefined),
    query: jest.fn(async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return queryResults.shift() ?? [];
    }),
  };
  const commercials = { appendEvent: jest.fn(async () => undefined) };
  const dataSource = { manager };
  const service = new SpotLedgerService(dataSource as never, commercials as never);
  return { service, calls, commercials, manager };
}

const base = {
  userId: 'u1',
  kind: 'clip' as const,
  provider: 'hedra' as const,
  model: 'hedra-character-3',
  estimatedUsd: 0.9071430001,
};

describe('settleCost', () => {
  it('Hedra com cost informado é confirmado', () => {
    expect(
      settleCost({ result: 'ok', actualUsd: 0.907143, costSource: 'provider_reported' }),
    ).toEqual({
      actualUsd: 0.907143,
      costSource: 'provider_reported',
      estimate: false,
    });
  });
  it('fal por unidades fica estimado', () => {
    expect(
      settleCost({ result: 'ok', actualUsd: 1.9, costSource: 'billable_units' }).estimate,
    ).toBe(true);
  });
  it('recusada antes de sair custa 0 e é confirmada', () => {
    expect(settleCost({ result: 'refused' })).toEqual({
      actualUsd: 0,
      costSource: 'tariff',
      estimate: false,
    });
  });
  it('falha depois de cobrada mantém o custo informado', () => {
    expect(
      settleCost({ result: 'failed', actualUsd: 0.5, costSource: 'provider_reported' }).actualUsd,
    ).toBe(0.5);
  });
  it('timeout sem valor deixa actualUsd nulo e estimado', () => {
    expect(settleCost({ result: 'timed_out' })).toEqual({
      actualUsd: null,
      costSource: 'tariff',
      estimate: true,
    });
  });
});

describe('SpotLedgerService', () => {
  it('abre a linha pending com ON CONFLICT na chave de idempotência e grava o evento do spot', async () => {
    const { service, calls, commercials } = setup([[{ id: 'c1', inserted: true }]]);
    const id = await service.recordPaidCall({
      ...base,
      attempt: 2,
      links: { spotId: 's1', versionId: 'v1', executionId: 'e1', candidateId: 'k1' },
    });
    expect(id).toBe('c1');
    expect(calls[0].sql).toContain('ON CONFLICT ("executionId","kind","attempt")');
    expect(calls[0].params).toEqual(
      expect.arrayContaining(['u1', 's1', 'v1', 'e1', 'k1', 'clip', 'hedra', 2, 0.907143]),
    );
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ refKind: 'spot', refId: 's1', kind: 'provider_cost' }),
    );
  });

  it('reentrega devolve o mesmo id e NÃO grava um segundo evento provider_cost (R12)', async () => {
    const { service, commercials } = setup([
      [{ id: 'c1', inserted: true }],
      [{ id: 'c1', inserted: false }],
    ]);
    const input = { ...base, links: { spotId: 's1', executionId: 'e1' } };
    expect(await service.recordPaidCall(input)).toBe(await service.recordPaidCall(input));
    expect(commercials.appendEvent).toHaveBeenCalledTimes(1);
  });

  it('imagem do kit não gera evento de spot', async () => {
    const { service, commercials } = setup([[{ id: 'c2', inserted: true }]]);
    await service.recordPaidCall({
      ...base,
      kind: 'image',
      provider: 'fal',
      links: { kitId: 'kit1' },
    });
    expect(commercials.appendEvent).not.toHaveBeenCalled();
  });

  it('fecha só linha pending e informa se mudou (UPDATE do driver devolve [linhas, rowCount])', async () => {
    const { service, calls } = setup([
      [[{ id: 'c1' }], 1],
      [[], 0],
    ]);
    const settle = {
      result: 'ok' as const,
      actualUsd: 0.9,
      costSource: 'provider_reported' as const,
    };
    expect(await service.settlePaidCall('c1', settle)).toBe(true);
    expect(await service.settlePaidCall('c1', settle)).toBe(false);
    expect(calls[0].sql).toContain(`"result" = 'pending'`);
    expect(calls[0].params.slice(0, 7)).toEqual([
      'c1',
      'ok',
      null,
      null,
      0.9,
      'provider_reported',
      false,
    ]);
  });

  it('com kit: a reentrega (UPDATE sem linha, [[], 0]) não soma o custo do kit de novo (R1)', async () => {
    const { service, commercials } = setup([
      [[{ id: 'c1' }], 1],
      [[], 0],
    ]);
    const cost = {
      call: 'candidate',
      provider: 'gemini',
      model: 'm',
      usage: null,
      costUsd: 0.05,
      rate: null,
    };
    const kit = { id: 'kit1', userId: 'u1', cost: cost as never };
    await service.settlePaidCall('c1', { result: 'ok' }, { kit });
    await service.settlePaidCall('c1', { result: 'ok' }, { kit });
    expect(commercials.appendEvent).toHaveBeenCalledTimes(1);
  });
});

describe('updatedRowCount — formato real do driver pg (R1)', () => {
  it.each([
    [[[{ id: 'a' }], 1], 1],
    [[[], 0], 0],
    [[[{ id: 'a' }, { id: 'b' }], 2], 2],
    [[{ id: 'a' }], 1],
    [[], 0],
    [undefined, 0],
  ])('%j → %i', (result, expected) => {
    expect(updatedRowCount(result)).toBe(expected);
  });
});
