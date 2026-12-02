import { dto, fail, setup } from './spot-confirm.fixture';

process.env.MC_FORMATS = 'spot';
process.env.MC_PIPELINE_PROVIDER = 'mock';

describe('SpotConfirmService — operações N+1', () => {
  it('set_preset segue sem confirmação: 422 SPOT_OPERATION_NOT_AVAILABLE, nada cobrado', async () => {
    const { service, state } = setup({
      quote: { operation: 'set_preset' },
      version: { status: 'finalized', rounds: 1 },
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_OPERATION_NOT_AVAILABLE',
    });
    expect(state.move).not.toHaveBeenCalled();
  });

  it('set_region delega ao serviço de região (0 crédito); update_offer e edit_script, ao de fala', async () => {
    const finalized = { status: 'finalized', rounds: 1 };
    const region = setup({ quote: { operation: 'set_region' }, version: finalized });
    await region.service.confirm('u1', 's1', dto);
    expect(region.regions.setRegion).toHaveBeenCalledTimes(1);
    expect(region.speech.confirm).not.toHaveBeenCalled();
    for (const operation of ['update_offer', 'edit_script']) {
      const speech = setup({ quote: { operation }, version: finalized });
      const result = await speech.service.confirm('u1', 's1', dto);
      expect(result.replayed).toBe(false);
      expect(speech.speech.confirm).toHaveBeenCalledTimes(1);
      expect(speech.queue.publish).not.toHaveBeenCalled();
    }
  });

  it('operação N+1 numa versão que ainda não terminou: 409 SPOT_INVALID_STATE, nada delegado', async () => {
    const { service, regions, speech } = setup({ quote: { operation: 'update_offer' } });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    expect(regions.setRegion).not.toHaveBeenCalled();
    expect(speech.confirm).not.toHaveBeenCalled();
  });

  it('operação N+1 que perdeu a corrida do CAS da cotação devolve o replay', async () => {
    const { service, speech } = setup({
      quote: { operation: 'edit_script' },
      version: { status: 'finalized', rounds: 1 },
    });
    speech.confirm.mockResolvedValueOnce(false);
    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
  });

  it('motor sem adapter (H3): recusa antes de cobrar', async () => {
    const { service, resolver, state } = setup();
    (resolver.resolve as jest.Mock).mockImplementation(() => {
      const { SpotPlanError } = jest.requireActual('../domain/spot-planner');
      throw new SpotPlanError('SPOT_TIER_UNAVAILABLE', 'sem motor');
    });
    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_TIER_UNAVAILABLE',
    });
    expect(state.move).not.toHaveBeenCalled();
  });
});
