import { beatSpokenText } from '../domain/spot-beats';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { ceilCent } from '../domain/spot-usd';
import { compiledFixture } from './spot-ops.fixture';
import { setup } from './spot-quote.fixture';

const CEILING_ENV = 'MC_SPOT_TIER_CEILING_ECONOMICO_USD';

const composedVersion = () => ({
  document: composedSpotDocument(),
  compiled: compiledFixture(18_181),
});

afterEach(() => {
  delete process.env[CEILING_ENV];
});

describe('SpotQuoteService: US$ da cotação no spot composto (D-17, C-13)', () => {
  it('em produce traz estimateUsd (o valor final do vídeo) e composedEstimateUsd (a estimativa guardada no spot)', async () => {
    const { service, saved } = setup(composedVersion());

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    expect(saved[0].estimatedUsd).toBeGreaterThan(0);
    expect(view.estimateUsd).toBeGreaterThan(ceilCent(saved[0].estimatedUsd));
    expect(view.composedEstimateUsd).toBe(1.24);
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

    expect(view.composedEstimateUsd).toBe(1.24);
  });

  it('generate_another: estimateUsd é o valor da rodada nova (clipes e inspeção), sem fala nem conferência', async () => {
    const { service, saved } = setup({
      document: composedSpotDocument(),
      compiled: compiledFixture(24_000),
      status: 'finalized',
      rounds: 1,
    });

    const view = await service.quote('u1', 's1', { operation: 'generate_another' });

    expect(saved[0].estimatedUsd).toBeCloseTo(1.203, 6);
    expect(view.estimateUsd).toBe(1.21);
  });

  it('edit_script: estimateUsd segue o valor da operação, como na 1.10', async () => {
    const { service, saved } = setup({
      ...composedVersion(),
      status: 'finalized',
      rounds: 1,
    });

    const view = await service.quote('u1', 's1', {
      operation: 'edit_script',
      params: { opening: 'Olha as ofertas da semana!' },
    });

    expect(view.estimateUsd).toBe(ceilCent(saved[0].estimatedUsd));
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

/** O documento composto com a fala de `letters` letras (a abertura absorve a diferença), para os cenários de duração e letras do valor final. */
function documentWithLetters(letters: number) {
  const document = composedSpotDocument();
  const total = () =>
    document.beats.reduce((sum, beat) => sum + beatSpokenText(beat).trim().length, 0);
  const opening = document.beats.find((beat) => beat.kind === 'opening');
  if (opening?.kind !== 'opening') throw new Error('o documento de teste não tem abertura');
  opening.text = 'a'.repeat(opening.text.length + letters - total());
  expect(total()).toBe(letters);
  return document;
}

describe('SpotQuoteService: o valor final do vídeo em produce no spot composto (D-25)', () => {
  const finalValue = async (seconds: number, letters = 360) => {
    const { service } = setup({
      document: documentWithLetters(letters),
      compiled: compiledFixture(Math.round(seconds * 1000)),
    });
    return service.quote('u1', 's1', { operation: 'produce' });
  };

  it.each([
    ['24,0 s e 360 letras: igual à estimativa guardada de 1,24', 24, 1.24],
    ['26,0 s: 1,34', 26, 1.34],
    ['22,5 s: 1,16', 22.5, 1.16],
    ['24,12 s: 1,25, o centavo a mais do arredondamento para cima', 24.12, 1.25],
  ])('%s', async (_name, seconds, expected) => {
    const view = await finalValue(seconds);

    expect(view.estimateUsd).toBe(expected);
    expect(view.composedEstimateUsd).toBe(1.24);
  });

  it('as letras entram na conta: 360 mais 3.000 letras de fala custam mais que 360, e a mesma duração', async () => {
    const same = await finalValue(24, 360);
    const longer = await finalValue(24, 3_360);

    expect(longer.estimateUsd).toBeGreaterThan(same.estimateUsd);
  });

  it('o texto das ofertas vem do beat da versão (nome e preço por extenso), e não do descritor congelado', async () => {
    const document = documentWithLetters(360);
    const offer = document.beats.find((beat) => beat.kind === 'offer');
    if (offer?.kind !== 'offer') throw new Error('sem oferta');
    offer.snapshot.name = `${offer.snapshot.name} ${'extra '.repeat(400)}`;
    const { service } = setup({ document, compiled: compiledFixture(24_000) });

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    expect(view.estimateUsd).toBeGreaterThan(1.24);
    expect(view.composedEstimateUsd).toBe(1.24);
  });

  it('a cotação gravada continua a do motor (clipes e inspeção): o valor final não vai para a coluna estimatedUsd', async () => {
    const { service, saved } = setup({
      document: documentWithLetters(360),
      compiled: compiledFixture(24_000),
    });

    await service.quote('u1', 's1', { operation: 'produce' });

    expect(saved[0].estimatedUsd).toBeCloseTo(1.203, 6);
  });
});
