import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { isAutoProduceVersion, SpotAutoProduceService } from './spot-auto-produce.service';

type Row = Record<string, any>;

function setup(compiledOver: Row = {}) {
  const moves: Row[] = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const opener = { open: jest.fn() };
  const providers = { resolve: jest.fn() };
  const service = new SpotAutoProduceService(state as never, opener as never, providers as never);
  const manager = { findOneBy: async () => ({ id: 'q9' }) };
  const args = {
    spot: { id: 's1' },
    version: { id: 'v2', rounds: 0, origin: 'update_offer' },
    document: spotDocFixture(),
    compiled: compiledFixture(18_000, compiledOver),
  } as never;
  return { service, manager: manager as never, args, moves, opener, providers };
}

describe('SpotAutoProduceService', () => {
  it('versão N+1: compiled → generating sozinha, rodada 0 aberta com a cotação que a gerou', async () => {
    const { service, manager, args, moves, opener } = setup();
    await service.proceed(manager, args);
    expect(moves.map((m) => [m.from, m.to])).toEqual([
      ['compiling', 'compiled'],
      ['compiled', 'generating'],
    ]);
    expect(moves[0].patch).not.toHaveProperty('ownCredits');
    expect(opener.open).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ versionId: 'v2', roundNumber: 0, quoteId: 'q9' }),
    );
  });

  it('roteiro fora da faixa de duração: needs_attention sem chamar o motor nem abrir rodada', async () => {
    const { service, manager, args, moves, opener, providers } = setup({
      warnings: [{ code: 'SPOT_DURATION_OUT_OF_RANGE', message: 'O roteiro ficou com 34 s.' }],
    });
    await service.proceed(manager, args);
    expect(moves).toEqual([
      expect.objectContaining({
        from: 'compiling',
        to: 'needs_attention',
        patch: expect.objectContaining({
          failure: expect.objectContaining({
            code: 'spot_duration_out_of_range',
            message: 'O roteiro ficou com 34 s.',
            action: 'ajustar_cena',
          }),
        }),
      }),
    ]);
    expect(opener.open).not.toHaveBeenCalled();
    expect(providers.resolve).not.toHaveBeenCalled();
  });

  it('só as origens de operação cobrada produzem sozinhas', () => {
    expect(isAutoProduceVersion({ origin: 'update_offer' })).toBe(true);
    expect(isAutoProduceVersion({ origin: 'edit_script' })).toBe(true);
    expect(isAutoProduceVersion({ origin: 'create' })).toBe(false);
    expect(isAutoProduceVersion({ origin: 'set_region' })).toBe(false);
  });
});
