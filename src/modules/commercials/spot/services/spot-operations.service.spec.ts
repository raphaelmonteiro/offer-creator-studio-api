import { spotDocFixture } from './spot-ops.fixture';
import { fail, NEW_REGION, Row, setup } from './spot-operations.testutil';

describe('SpotOperationsService.setRegion (D40)', () => {
  it('cria a versão N+1 com 0 crédito, copia a tomada escolhida (mesmo arquivo) e só remonta', async () => {
    const { service, ctx, saved, moves, queue, updates } = setup();
    await expect(service.setRegion(ctx)).resolves.toBe(true);
    const version = saved.find(([e]) => e === 'McSpotVersion')![1];
    expect(version).toMatchObject({
      version: 2,
      origin: 'set_region',
      status: 'approved',
      ownCredits: 0,
      accumulatedCredits: 21,
      rounds: 1,
      compileHash: 'ch',
      document: { region: NEW_REGION },
    });
    const copy = saved.find(([e]) => e === 'McSpotCandidate')![1];
    expect(copy).toMatchObject({
      round: 0,
      idx: 0,
      assetId: 'clip-1',
      chosen: true,
      status: 'ready',
      measured: { inherited: true, inheritedFrom: 'c0', durationMs: 18_000 },
    });
    expect((copy.measured as { window: { scale: number } }).window.scale).toBe(0.98);
    expect(updates).toContainEqual(['McSpot', { id: 's1' }, { currentVersionId: version.id }]);
    expect(moves).toEqual([expect.objectContaining({ from: 'approved', to: 'assembling' })]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.render',
      expect.objectContaining({ type: 'spot_assemble' }),
      expect.anything(),
    );
    // nenhuma chamada ao motor: nada de job de clipe
    expect(queue.publish).not.toHaveBeenCalledWith('mc.spot', expect.anything(), expect.anything());
  });

  it('região sobre um bloco coberto: 422 SPOT_REGION_INVALID e nada é criado', async () => {
    const covered = {
      id: 'price',
      kind: 'price',
      box: { x: 0.1, y: 0.7, w: 0.2, h: 0.1 },
      offerBeatId: null,
      layer: { source: 'art_pixels' },
    };
    const { service, ctx, saved } = setup();
    (ctx as Row).document = spotDocFixture({
      coverage: { status: 'confirmed', source: 'operator', regions: [covered] },
      region: { x: 0.5, y: 0.66, w: 0.45, h: 0.34 },
    });
    (ctx as { quote: { params: unknown } }).quote.params = {
      region: { x: 0.05, y: 0.62, w: 0.5, h: 0.378 },
    };
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_REGION_INVALID',
    });
    expect(saved).toHaveLength(0);
  });

  it('art_as_is: janela menor que a inicial: 422 CHARACTER_UNCOVERED e nada é criado (B7)', async () => {
    const { service, ctx, saved } = setup({
      quoteParams: { region: { x: 0, y: 0.7, w: 0.4, h: 0.3 } },
    });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_REGION_INVALID',
      reason: 'CHARACTER_UNCOVERED',
    });
    expect(saved).toHaveLength(0);
  });

  it('proporção diferente: 422 SPOT_REGION_ASPECT_CHANGED', async () => {
    const { service, ctx } = setup({ quoteParams: { region: { x: 0, y: 0.5, w: 0.45, h: 0.5 } } });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_REGION_ASPECT_CHANGED',
    });
  });

  it('a tomada ficaria cortada na região nova (movimento encosta no topo): 422 SPOT_CLIP_CROPPED', async () => {
    const { service, ctx, saved } = setup({
      chosen: { framing: { ok: true, bbox: { x: 0.2, y: 0, w: 0.5, h: 0.6 }, score: 0.9 } },
    });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      code: 'SPOT_CLIP_CROPPED',
      reason: 'CROPPED_EDGE',
    });
    expect(saved).toHaveLength(0);
  });

  it('versão sem tomada escolhida: 409 SPOT_INVALID_STATE', async () => {
    const { service, ctx } = setup({ chosen: null });
    expect(await fail(service.setRegion(ctx))).toMatchObject({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
  });

  it('perdeu a corrida da cotação: devolve false e não cria nada; revisão velha: 409', async () => {
    const lost = setup({ claim: 0 });
    await expect(lost.service.setRegion(lost.ctx)).resolves.toBe(false);
    expect(lost.saved).toHaveLength(0);
    const stale = setup({ revision: 5 });
    expect(await fail(stale.service.setRegion(stale.ctx))).toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(stale.saved).toHaveLength(0);
  });
});
