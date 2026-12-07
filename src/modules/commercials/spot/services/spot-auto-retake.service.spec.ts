import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { SpotAutoRetakeService } from './spot-auto-retake.service';

jest.mock('../domain/spot-document.migrations', () => ({
  migrateSpotDocument: (document: unknown) => document,
}));
jest.mock('../domain/spot-quote', () => ({
  ...jest.requireActual('../domain/spot-quote'),
  roundCost: () => ({ clipsUsd: 1.3, visionUsd: 0.01, plan: {}, etaSeconds: 100 }),
}));

type Row = Record<string, unknown>;

const flagged = {
  id: 'c0',
  versionId: 'v1',
  round: 0,
  idx: 0,
  status: 'ready',
  executionId: 'e0',
  inspection: { status: 'flagged' },
  framing: { ok: true },
};

function setup(opts: { spentUsd?: number; takes?: number; status?: string } = {}) {
  const version = {
    id: 'v1',
    spotId: 's1',
    status: opts.status ?? 'generating',
    ownCredits: 14,
    accumulatedCredits: 14,
    compileHash: 'h',
    document: { tier: 'economico' },
    compiled: { totalMs: 21_000 },
  };
  const manager = {
    findOneOrFail: jest.fn(async () => version),
    countBy: jest.fn(async () => opts.takes ?? 1),
    findOneByOrFail: jest.fn(async () => ({
      meta: { quoteId: 'q1', uploads: { image: 'u' }, roundInputs: { side: 'right' }, x: 1 },
    })),
    update: jest.fn(),
  };
  const opener = { openRetake: jest.fn() };
  const service = new SpotAutoRetakeService(
    { transaction: (fn: (m: unknown) => unknown) => fn(manager) } as never,
    opener as never,
    { versionSpentUsd: async () => opts.spentUsd ?? 1.3 } as never,
  );
  const open = (rows: Row[] = [flagged]) =>
    service.open(version as never, rows as unknown as McSpotCandidate[]);
  return { open, opener, manager };
}

describe('SpotAutoRetakeService', () => {
  it('a primeira tomada com alerta abre a segunda, cobra uma tomada e reaproveita os envios', async () => {
    const { open, opener, manager } = setup();
    await expect(open()).resolves.toBe(true);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'v1' },
      { ownCredits: 28, accumulatedCredits: 28 },
    );
    expect(opener.openRetake).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        roundNumber: 0,
        quoteId: 'q1',
        credits: 14,
        reuse: { quoteId: 'q1', uploads: { image: 'u' }, roundInputs: { side: 'right' } },
      }),
    );
  });

  it.each([
    ['sem alerta', [{ ...flagged, inspection: { status: 'ok' } }]],
    ['primeira falhou', [{ ...flagged, status: 'failed' }]],
    ['rodada já com duas', [flagged, { ...flagged, id: 'c1', idx: 1 }]],
  ])('%s: não abre outra', async (_what, rows) => {
    const { open, opener, manager } = setup();
    await expect(open(rows)).resolves.toBe(false);
    expect(opener.openRetake).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('acima da trava de gasto da versão: apresenta a primeira sem cobrar outra', async () => {
    const { open, opener } = setup({ spentUsd: 8.5 });
    await expect(open()).resolves.toBe(false);
    expect(opener.openRetake).not.toHaveBeenCalled();
  });

  it('segunda já aberta por outra entrega do job: não cobra de novo', async () => {
    const { open, opener, manager } = setup({ takes: 2 });
    await expect(open()).resolves.toBe(true);
    expect(opener.openRetake).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('versão que saiu de generating (cancelada): não abre', async () => {
    const { open, opener } = setup({ status: 'canceled' });
    await expect(open()).resolves.toBe(false);
    expect(opener.openRetake).not.toHaveBeenCalled();
  });
});
