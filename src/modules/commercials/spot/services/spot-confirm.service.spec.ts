import { dto, fail, setup } from './spot-confirm.fixture';

process.env.MC_FORMATS = 'spot';
process.env.MC_PIPELINE_PROVIDER = 'mock';

describe('SpotConfirmService', () => {
  it('produce: cobra os créditos COTADOS, abre 2 candidatos + 2 execuções e enfileira o worker', async () => {
    const { service, state, queue, saved } = setup();
    const result = await service.confirm('u1', 's1', dto);
    expect(result.replayed).toBe(false);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'compiled',
        to: 'generating',
        expectedRevision: 4,
        patch: expect.objectContaining({ rounds: 1, ownCredits: 20, accumulatedCredits: 20 }),
      }),
    );
    const candidates = saved.filter((s) => s.entity === 'McSpotCandidate').map((s) => s.row);
    expect(candidates.map((c) => [c.round, c.idx, c.variant, c.status ?? 'pending'])).toEqual([
      [0, 0, 'apresenta/v0', 'pending'],
      [0, 1, 'apresenta/v1', 'pending'],
    ]);
    expect(saved.filter((s) => s.entity === 'McSpotExecution')).toHaveLength(2);
    expect(queue.publish).toHaveBeenCalledTimes(1);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      { kind: 'clip', spotId: 's1', versionId: 'v1', round: 0 },
      expect.objectContaining({ singletonKey: 'spot-clip:v1:0' }),
    );
  });

  it('gerar outro: a rodada nova é a de número `rounds` e a versão fica em generating', async () => {
    const { service, queue, state } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'rejected', rounds: 1 },
    });
    await service.confirm('u1', 's1', dto);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ from: 'rejected', patch: expect.objectContaining({ rounds: 2 }) }),
    );
    expect(queue.publish.mock.calls[0][1]).toMatchObject({ round: 1 });
  });

  it('repetição do mesmo quoteId: devolve o estado atual (replayed), sem gastar nem enfileirar', async () => {
    const { service, state, queue } = setup({ quote: { confirmedAt: new Date() } });
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
    expect(state.move).not.toHaveBeenCalled();
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('corrida: se outra confirmação ganhou o CAS da cotação, esta devolve o replay sem cobrar', async () => {
    const { service, state, queue } = setup({ claimAffected: 0 });
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
    expect(state.move).not.toHaveBeenCalled();
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('revisão velha (corpo ou cotação): 409 REVISION_CONFLICT, nada cobrado', async () => {
    const stale = setup({ spot: { revision: 5 } });
    expect(await fail(stale.service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    const body = setup();
    expect(await fail(body.service.confirm('u1', 's1', { ...dto, expectedRevision: 3 }))).toEqual({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(stale.state.move).not.toHaveBeenCalled();
    expect(stale.queue.publish).not.toHaveBeenCalled();
  });

  it('cotação inexistente 404, vencida 409, bloqueada pelo teto 422', async () => {
    expect(await fail(setup({ quote: null }).service.confirm('u1', 's1', dto))).toEqual({
      status: 404,
      code: 'SPOT_QUOTE_NOT_FOUND',
    });
    expect(
      await fail(
        setup({ quote: { expiresAt: new Date(Date.now() - 1) } }).service.confirm('u1', 's1', dto),
      ),
    ).toEqual({ status: 409, code: 'SPOT_QUOTE_EXPIRED' });
    const blocked = setup({
      quote: { blocked: { code: 'SPOT_TIER_CEILING_EXCEEDED', message: 'm' } },
    });
    expect(await fail(blocked.service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_TIER_CEILING_EXCEEDED',
    });
    expect(blocked.queue.publish).not.toHaveBeenCalled();
  });

  it('gerar outro numa versão finalizada: rodada nova, a entrega e as tomadas anteriores seguem valendo', async () => {
    const { service, state, saved } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'finalized', rounds: 2, ownCredits: 20, accumulatedCredits: 20 },
    });
    await service.confirm('u1', 's1', dto);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'finalized',
        to: 'generating',
        patch: expect.objectContaining({ rounds: 3, ownCredits: 39 }),
      }),
    );
    // só as 2 tomadas novas (rodada 2) são criadas; nada das rodadas anteriores é regravado
    const candidates = saved.filter((s) => s.entity === 'McSpotCandidate').map((s) => s.row);
    expect(candidates.map((c) => [c.round, c.idx])).toEqual([
      [2, 0],
      [2, 1],
    ]);
  });

  it('gerar outro com uma rodada em andamento: 409 SPOT_INVALID_STATE, nunca duas rodadas simultâneas', async () => {
    const { service, queue } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'generating', rounds: 1 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('o 3º gerar outro é refeito no confirm (422), mesmo com cotação antiga', async () => {
    const { service, queue } = setup({
      quote: { operation: 'generate_another' },
      version: { status: 'in_review', rounds: 3 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_VERSION_CAP_REACHED',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('versão que mudou de estado entre a cotação e o confirm: 409 SPOT_INVALID_STATE e nada gravado', async () => {
    const { service, queue } = setup({ moveWins: false });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });
});
