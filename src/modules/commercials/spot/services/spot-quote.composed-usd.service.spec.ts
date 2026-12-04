import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { compiledFixture } from './spot-ops.fixture';
import { setup } from './spot-quote.fixture';

const CEILING_ENV = 'MC_SPOT_TIER_CEILING_ECONOMICO_USD';
const ceilCent = (usd: number) => Math.ceil(Math.round(usd * 1e6) / 1e4 - 1e-9) / 100;

const composedVersion = () => ({
  document: composedSpotDocument(),
  compiled: compiledFixture(18_181),
});

afterEach(() => {
  delete process.env[CEILING_ENV];
});

describe('SpotQuoteService: US$ da cotação no spot composto (D-17, C-13)', () => {
  it('traz estimateUsd (a cotação, para cima no centavo) e composedEstimateUsd (a estimativa guardada no spot)', async () => {
    const { service, saved } = setup(composedVersion());

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    expect(saved[0].estimatedUsd).toBeGreaterThan(0);
    expect(view.estimateUsd).toBe(ceilCent(saved[0].estimatedUsd));
    expect(view.composedEstimateUsd).toBe(2.44);
    expect(view).toMatchObject({ operation: 'produce', credits: expect.any(Number) });
  });

  it.each([
    ['generate_another', { operation: 'generate_another' as const }],
    [
      'edit_script',
      { operation: 'edit_script' as const, params: { opening: 'Olha as ofertas da semana!' } },
    ],
  ])('%s no spot composto também traz os dois valores', async (_name, body) => {
    const { service } = setup({ ...composedVersion(), status: 'finalized', rounds: 1 });

    const view = await service.quote('u1', 's1', body);

    expect(view.estimateUsd).toEqual(expect.any(Number));
    expect(view.composedEstimateUsd).toBe(2.44);
  });

  it('modo atual (o spot de hoje): a resposta de hoje, sem campo em US$', async () => {
    const { service } = setup();

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    expect(Object.keys(view).sort()).toEqual([
      'blocked',
      'breakdown',
      'credits',
      'etaSeconds',
      'expectedRevision',
      'expiresAt',
      'operation',
      'quoteId',
    ]);
  });
});

/** Um teto a 60% da cotação de produce: a rodada passa do teto da qualidade e cabe no teto da versão (3x). */
async function tightCeiling(version: Parameters<typeof setup>[0]): Promise<void> {
  const probe = setup(version);
  await probe.service.quote('u1', 's1', { operation: 'produce' });
  process.env[CEILING_ENV] = String(probe.saved[0].estimatedUsd * 0.6);
}

describe('SpotQuoteService: a mensagem do teto no spot composto (D-17)', () => {
  const CEILING_CODE = 'SPOT_TIER_CEILING_EXCEEDED';

  it('acima do teto: blocked leva a mensagem do modo novo, na resposta e na cotação gravada (é a que o confirm lança)', async () => {
    await tightCeiling(composedVersion());
    const { service, saved } = setup(composedVersion());

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    const blocked = {
      code: CEILING_CODE,
      message:
        'Esta produção passa do limite do nível escolhido: encurte o texto da abertura ou do fechamento.',
    };
    expect(view.blocked).toEqual(blocked);
    expect(saved[0].blocked).toEqual(blocked);
  });

  it('modo atual acima do teto: a mensagem de hoje ("tire uma oferta ou encurte o texto")', async () => {
    await tightCeiling({});
    const { service } = setup();

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    expect(view.blocked).toEqual({
      code: CEILING_CODE,
      message:
        'Esta produção passa do limite do nível escolhido: tire uma oferta ou encurte o texto.',
    });
  });

  it('abaixo do teto: blocked é null no spot composto', async () => {
    const { service } = setup(composedVersion());

    expect((await service.quote('u1', 's1', { operation: 'produce' })).blocked).toBeNull();
  });
});
