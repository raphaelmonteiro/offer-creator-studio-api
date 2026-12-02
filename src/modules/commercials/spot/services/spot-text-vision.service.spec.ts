import { SpotTextVisionService } from './spot-text-vision.service';

const links = { spotId: 's', versionId: 'v' };

function setup() {
  const gemini = { describeImages: jest.fn() };
  const ledger = {
    recordPaidCall: jest.fn(async () => 'call'),
    settlePaidCall: jest.fn(async () => true),
  };
  return {
    gemini,
    ledger,
    service: new SpotTextVisionService(gemini as never, ledger as never),
  };
}

describe('SpotTextVisionService', () => {
  const env = { kit: process.env.MC_KIT_PROVIDER, mock: process.env.MC_SPOT_MODEL_FACING_MOCK };
  afterEach(() => {
    process.env.MC_KIT_PROVIDER = env.kit;
    if (env.kit === undefined) delete process.env.MC_KIT_PROVIDER;
    if (env.mock === undefined) delete process.env.MC_SPOT_MODEL_FACING_MOCK;
    else process.env.MC_SPOT_MODEL_FACING_MOCK = env.mock;
  });

  it('mock: ok passa e text recusa com SPOT_MODEL_FACING_HAS_TEXT, sem ledger nem rede', async () => {
    process.env.MC_KIT_PROVIDER = 'mock';
    const { service, gemini, ledger } = setup();
    process.env.MC_SPOT_MODEL_FACING_MOCK = 'ok';
    await expect(
      service.assertNoLegibleText({ image: Buffer.from('x'), userId: 'u', links }),
    ).resolves.toBe(true);
    process.env.MC_SPOT_MODEL_FACING_MOCK = 'text';
    await expect(
      service.assertNoLegibleText({ image: Buffer.from('x'), userId: 'u', links }),
    ).rejects.toMatchObject({ code: 'SPOT_MODEL_FACING_HAS_TEXT' });
    expect(gemini.describeImages).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
  });

  it('real: abre a linha de visão antes, fecha com o custo e recusa quando há texto legível', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = setup();
    gemini.describeImages.mockResolvedValue('{"hasText": true, "boxes": []}');
    await expect(
      service.assertNoLegibleText({ image: Buffer.from('x'), userId: 'u', links }),
    ).rejects.toMatchObject({ code: 'SPOT_MODEL_FACING_HAS_TEXT' });
    expect(ledger.recordPaidCall).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'vision', provider: 'gemini' }),
    );
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'ok' }),
    );
  });

  it('visão fora do ar não bloqueia: devolve null e a linha fecha como falha', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = setup();
    gemini.describeImages.mockRejectedValue(new Error('rede'));
    await expect(
      service.assertNoLegibleText({ image: Buffer.from('x'), userId: 'u', links }),
    ).resolves.toBeNull();
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'failed' }),
    );
  });

  it('resposta que não é o JSON esperado: null (nunca "sem texto" por engano)', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini } = setup();
    gemini.describeImages.mockResolvedValue('não sei dizer');
    await expect(
      service.assertNoLegibleText({ image: Buffer.from('x'), userId: 'u', links }),
    ).resolves.toBeNull();
  });
});
