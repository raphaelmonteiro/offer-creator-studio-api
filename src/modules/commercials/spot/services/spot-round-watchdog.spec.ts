import { SpotRoundWatchdog } from './spot-round-watchdog';

function setup(opts: { orphans?: unknown[]; generating?: number } = {}) {
  const dataSource = {
    query: jest.fn(async () => opts.orphans ?? []),
    getRepository: () => ({ countBy: async () => opts.generating ?? 0 }),
  };
  const queue = { publish: jest.fn() };
  const clips = { abortRound: jest.fn() };
  const watchdog = new SpotRoundWatchdog(dataSource as never, queue as never, clips as never);
  return { watchdog, queue, clips, dataSource };
}

const orphan = { id: 'v1', spotId: 's1', rounds: 2 };

describe('SpotRoundWatchdog (B2)', () => {
  it('sem versão órfã: não faz nada', async () => {
    const { watchdog, queue, clips } = setup();
    await expect(watchdog.recover()).resolves.toBe(0);
    expect(queue.publish).not.toHaveBeenCalled();
    expect(clips.abortRound).not.toHaveBeenCalled();
  });

  it('órfã sem tomada no estúdio: fecha a rodada com provider_transient', async () => {
    const { watchdog, clips } = setup({ orphans: [orphan] });
    await watchdog.recover();
    expect(clips.abortRound).toHaveBeenCalledWith(
      { spotId: 's1', versionId: 'v1', round: 1 },
      expect.objectContaining({ message: 'rodada sem job vivo' }),
    );
  });

  it('órfã com tomada no estúdio: volta a acompanhar (poll novo), sem fechar nem perder o clipe pago', async () => {
    const { watchdog, queue, clips } = setup({ orphans: [orphan], generating: 1 });
    await watchdog.recover();
    expect(clips.abortRound).not.toHaveBeenCalled();
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      { kind: 'clip', spotId: 's1', versionId: 'v1', round: 1, poll: 1 },
      expect.objectContaining({ singletonKey: expect.stringContaining('spot-clip:v1:1:wd') }),
    );
  });

  it('R59: versão órfã que falha não derruba as demais do ciclo', async () => {
    const { watchdog, clips } = setup({
      orphans: [orphan, { id: 'v2', spotId: 's2', rounds: 1 }],
    });
    clips.abortRound.mockRejectedValueOnce(new Error('state.move recusado'));
    await expect(watchdog.recover()).resolves.toBe(2);
    expect(clips.abortRound).toHaveBeenCalledTimes(2);
  });
});
