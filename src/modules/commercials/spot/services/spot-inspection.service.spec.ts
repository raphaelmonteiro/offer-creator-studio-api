import { SpotInspectionService } from './spot-inspection.service';

const request = {
  userId: 'u',
  mode: 'over_art' as const,
  reference: Buffer.from('r'),
  frames: [Buffer.from('a'), Buffer.from('b')],
  links: { spotId: 's', versionId: 'v', candidateId: 'c', executionId: 'e', attempt: 2 },
};

function setup() {
  const gemini = { describeImages: jest.fn() };
  const ledger = {
    recordPaidCall: jest.fn(async () => 'call'),
    settlePaidCall: jest.fn(async () => true),
  };
  return { gemini, ledger, service: new SpotInspectionService(gemini as never, ledger as never) };
}

describe('SpotInspectionService', () => {
  const keep = { ...process.env };
  afterEach(() => {
    process.env = { ...keep };
  });

  it('mock: cenários text/face/down, sem rede e sem ledger', async () => {
    process.env.MC_KIT_PROVIDER = 'mock';
    const { service, gemini, ledger } = setup();
    process.env.MC_SPOT_INSPECT_MOCK = 'text';
    expect((await service.inspect(request)).inventedText).toBe(true);
    process.env.MC_SPOT_INSPECT_MOCK = 'face';
    expect((await service.inspect(request)).inventedFace).toBe(true);
    process.env.MC_SPOT_INSPECT_MOCK = 'down';
    expect((await service.inspect(request)).status).toBe('unavailable');
    expect(gemini.describeImages).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
  });

  it('real: linha `vision` ligada ao candidato e à tentativa, fecha com o custo e sinaliza texto', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = setup();
    gemini.describeImages.mockResolvedValue('{"inventedText": true, "inventedFace": false}');
    const result = await service.inspect(request);
    expect(result).toMatchObject({ status: 'flagged', inventedText: true });
    expect(ledger.recordPaidCall).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'vision',
        provider: 'gemini',
        attempt: 2,
        links: expect.objectContaining({ candidateId: 'c', executionId: 'e' }),
      }),
    );
    expect(gemini.describeImages.mock.calls[0][0].images).toHaveLength(3);
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'ok' }),
    );
  });

  it('real: provedor fora do ar não bloqueia (unavailable) e o custo falho fica no ledger', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = setup();
    gemini.describeImages.mockRejectedValue(new Error('503'));
    const result = await service.inspect(request);
    expect(result.status).toBe('unavailable');
    expect(result.notes[0]).toMatch(/Não foi possível conferir/);
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: expect.any(String) }),
    );
  });

  it('MC_SPOT_INSPECTION=off: nenhuma chamada, status unavailable', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    process.env.MC_SPOT_INSPECTION = 'off';
    const { service, gemini, ledger } = setup();
    expect((await service.inspect(request)).status).toBe('unavailable');
    expect(gemini.describeImages).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
  });
});
