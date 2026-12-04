import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { fail, setup } from './spot-operations.testutil';

const nextDocument = () => {
  const document = composedSpotDocument();
  document.art.assetId = 'art-nova';
  document.art.hash = 'h-novo';
  return document;
};

describe('SpotOperationsService.reassemble: só remonta com o documento novo (card só na tela do spot composto)', () => {
  it('cria a versão N+1 aprovada, 0 crédito, roteiro herdado, tomada escolhida copiada e a montagem enfileirada', async () => {
    const { service, ctx, saved, updates, moves, queue } = setup();
    const document = nextDocument();

    await expect(service.reassemble(ctx, document)).resolves.toBe(true);

    const version = saved.find(([e]) => e === 'McSpotVersion')![1];
    expect(version).toMatchObject({
      version: 2,
      origin: 'update_offer',
      status: 'approved',
      ownCredits: 0,
      accumulatedCredits: 21,
      rounds: 1,
      compileHash: 'ch',
      document: { art: { assetId: 'art-nova', hash: 'h-novo' } },
    });
    const copy = saved.find(([e]) => e === 'McSpotCandidate')![1];
    expect(copy).toMatchObject({
      round: 0,
      assetId: 'clip-1',
      chosen: true,
      status: 'ready',
      measured: { inherited: true, inheritedFrom: 'c0', durationMs: 18_000 },
      framing: { ok: true, score: 0.9 },
    });
    expect((copy.measured as { window: unknown }).window).toEqual({ scale: 0.98, dx: 10, dy: -4 });
    expect(updates).toContainEqual(['McSpot', { id: 's1' }, { currentVersionId: version.id }]);
    expect(moves).toEqual([expect.objectContaining({ from: 'approved', to: 'assembling' })]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.render',
      expect.objectContaining({ type: 'spot_assemble' }),
      expect.objectContaining({ singletonKey: expect.stringContaining(':offer:4') }),
    );
    expect(queue.publish).not.toHaveBeenCalledWith('mc.spot', expect.anything(), expect.anything());
  });

  it('a região do personagem não muda: a janela herdada é a mesma, sem escala', async () => {
    const { service, ctx, saved } = setup({
      chosen: { measured: { window: { scale: 1.2, dx: 3, dy: -7 } } },
    });

    await service.reassemble(ctx, nextDocument());

    const copy = saved.find(([e]) => e === 'McSpotCandidate')![1];
    expect((copy.measured as { window: unknown }).window).toEqual({ scale: 1.2, dx: 3, dy: -7 });
  });

  it('o gancho do uso único roda depois de a cotação ser consumida e antes de a versão ser criada', async () => {
    const { service, ctx, saved } = setup();
    const order: string[] = [];
    const afterClaim = jest.fn(async () => {
      order.push(`gancho com ${saved.length} linhas salvas`);
    });

    await service.reassemble(ctx, nextDocument(), afterClaim);

    expect(order).toEqual(['gancho com 0 linhas salvas']);
    expect(afterClaim).toHaveBeenCalledTimes(1);
  });

  it('gancho que lança (arte já usada): nada é criado nem enfileirado', async () => {
    const { service, ctx, saved, queue, moves } = setup();

    const refusal = await fail(
      service.reassemble(ctx, nextDocument(), async () => {
        throw Object.assign(new Error('usada'), { code: 'SPOT_COMPOSED_ART_USED' });
      }),
    );

    expect(refusal).toMatchObject({ code: 'SPOT_COMPOSED_ART_USED' });
    expect(saved).toHaveLength(0);
    expect(moves).toHaveLength(0);
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('perdeu a corrida da cotação: false, sem rodar o gancho (o uso único é de quem ganhou)', async () => {
    const { service, ctx, saved } = setup({ claim: 0 });
    const afterClaim = jest.fn();

    await expect(service.reassemble(ctx, nextDocument(), afterClaim)).resolves.toBe(false);

    expect(afterClaim).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });

  it('versão sem tomada escolhida: 409 SPOT_INVALID_STATE; revisão velha: 409 REVISION_CONFLICT', async () => {
    const noClip = setup({ chosen: null });
    expect(await fail(noClip.service.reassemble(noClip.ctx, nextDocument()))).toMatchObject({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    const stale = setup({ revision: 5 });
    expect(await fail(stale.service.reassemble(stale.ctx, nextDocument()))).toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(stale.saved).toHaveLength(0);
  });
});
