import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotOperationsService } from './spot-operations.service';

export type Row = Record<string, unknown>;

export const NEW_REGION = { x: 0, y: 0.592, w: 0.54, h: 0.408 };

type SetupOptions = { quoteParams?: Row; chosen?: Row | null; claim?: number; revision?: number };

function chosenCandidate(chosen: Row | null | undefined) {
  if (chosen === null) return null;
  return {
    id: 'c0',
    engineKey: 'hedra_c3',
    engineModel: 'hedra-character-3',
    assetId: 'clip-1',
    variant: 'apresenta/v0',
    measured: { durationMs: 18_000, window: { scale: 0.98, dx: 10, dy: -4 } },
    framing: { ok: true, bbox: { x: 0.2, y: 0.2, w: 0.5, h: 0.7 }, score: 0.9 },
    inspection: { status: 'ok', notes: [] },
    ...chosen,
  };
}

function versionRow() {
  return {
    id: 'v1',
    version: 1,
    schemaVersion: 1,
    status: 'finalized',
    compiled: compiledFixture(18_000),
    compileHash: 'ch',
    accumulatedCredits: 21,
    chosenCandidateId: 'c0',
  };
}

function fakeManager(spot: Row, opts: SetupOptions) {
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
      saved.push([row.__e as string, row]);
      return { ...row, id: row.id ?? 'copy-1' };
    }),
    update: jest.fn(async (e: { name: string }, w: unknown, p: Row) => {
      updates.push([e.name, w, p]);
    }),
  };
  return { manager, saved, updates };
}

export function setup(opts: SetupOptions = {}) {
  const spot = { id: 's1', userId: 'u1', revision: opts.revision ?? 4, currentVersionId: 'v1' };
  const chosen = chosenCandidate(opts.chosen);
  const { manager, saved, updates } = fakeManager(spot, opts);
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
    version: versionRow(),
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

export const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({
      status: e.status,
      code: e.response?.code ?? e.code,
      reason: e.response?.details?.reason ?? e.details?.reason,
    }),
  );
