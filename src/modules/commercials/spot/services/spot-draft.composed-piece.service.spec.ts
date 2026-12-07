import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { composedQuoteUsd } from '../domain/spot-composed-quote-usd';
import type { SpotDocument } from '../domain/spot-document';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { draftSetup } from './spot-draft.testutil';

const PREMIUM_ENV = 'MC_SPOT_PREMIUM_ENABLED';
const CHARACTER_STAYS =
  'Na peça composta, o personagem fica onde você o pôs na peça e não muda aqui.';
const OVER_THE_ART = 'Na peça composta, o personagem fica sobre a arte da peça.';
const REGIONS_FROM_PIECE = 'Na peça composta, as regiões vêm da peça e não mudam aqui.';
const UNAVAILABLE = 'SPOT_COMPOSED_OPERATION_UNAVAILABLE';

beforeAll(() => {
  process.env.MC_FORMATS = 'spot';
  process.env[PREMIUM_ENV] = 'true';
});
afterAll(() => {
  delete process.env.MC_FORMATS;
  delete process.env[PREMIUM_ENV];
});

const composed = (): SpotDocument => composedSpotDocument();
const refusal = (code: string, message: string) => ({
  status: 422,
  response: { code, message },
});

/** O que o `PATCH` gravou na versão (draft) ou levou à máquina de estados (compiled). */
const savedDocument = (world: ReturnType<typeof draftSetup>, status: 'draft' | 'compiled') => {
  if (status === 'draft') {
    const call = world.manager.update.mock.calls.find(([entity]) => entity === McSpotVersion);
    return call[2].document as SpotDocument;
  }
  return world.state.move.mock.calls[0][1].patch.document as SpotDocument;
};

describe('PATCH draft do spot composto: o que não muda (D-26)', () => {
  const nothingSaved = (world: ReturnType<typeof draftSetup>) => {
    expect(world.manager.update).not.toHaveBeenCalled();
    expect(world.state.move).not.toHaveBeenCalled();
    expect(world.commercials.appendEvent).not.toHaveBeenCalled();
  };

  it('region diferente da atual: 422 com "o personagem fica onde você o pôs", e nada é gravado', async () => {
    const world = draftSetup('draft', 3, composed());
    const region = { ...composed().region, x: 0.3 };

    await expect(
      world.service.update('u1', 's1', { expectedRevision: 3, region }),
    ).rejects.toMatchObject(refusal(UNAVAILABLE, CHARACTER_STAYS));
    nothingSaved(world);
  });

  it('mode full_frame: 422 com "o personagem fica sobre a arte da peça", e nada é gravado', async () => {
    const world = draftSetup('draft', 3, composed());

    await expect(
      world.service.update('u1', 's1', { expectedRevision: 3, mode: 'full_frame' }),
    ).rejects.toMatchObject(refusal(UNAVAILABLE, OVER_THE_ART));
    nothingSaved(world);
  });

  it('contextSource art_as_is: 422 com "as regiões vêm da peça", e nada é gravado', async () => {
    const world = draftSetup('draft', 3, composed());

    await expect(
      world.service.update('u1', 's1', { expectedRevision: 3, contextSource: 'art_as_is' }),
    ).rejects.toMatchObject(refusal(UNAVAILABLE, REGIONS_FROM_PIECE));
    nothingSaved(world);
  });

  it('a ordem das recusas é região, modo e origem: cada uma ganha das seguintes', async () => {
    const region = { ...composed().region, x: 0.3 };
    const all = { region, mode: 'full_frame', contextSource: 'art_as_is' } as const;
    const modeAndContext = { mode: 'full_frame', contextSource: 'art_as_is' } as const;

    for (const [patch, message] of [
      [all, CHARACTER_STAYS],
      [modeAndContext, OVER_THE_ART],
    ] as const) {
      const world = draftSetup('draft', 3, composed());
      await expect(
        world.service.update('u1', 's1', { expectedRevision: 3, ...patch }),
      ).rejects.toMatchObject(refusal(UNAVAILABLE, message));
    }
  });

  it('as recusas vêm antes de assertTierAndMode: o modo errado com a qualidade desligada é a recusa do modo composto', async () => {
    delete process.env[PREMIUM_ENV];
    try {
      const world = draftSetup('draft', 3, composed());

      await expect(
        world.service.update('u1', 's1', {
          expectedRevision: 3,
          tier: 'premium',
          mode: 'full_frame',
        }),
      ).rejects.toMatchObject(refusal(UNAVAILABLE, OVER_THE_ART));
      nothingSaved(world);
    } finally {
      process.env[PREMIUM_ENV] = 'true';
    }
  });

  it('o corpo da tela de hoje (tier, mode over_art, preset, opening e closing) passa: 200 e o fechamento novo vale', async () => {
    const world = draftSetup('draft', 3, composed());

    await world.service.update('u1', 's1', {
      expectedRevision: 3,
      tier: 'economico',
      mode: 'over_art',
      preset: 'apresenta',
      opening: 'Olha só!',
      closing: 'Volte sempre!',
    });

    const document = savedDocument(world, 'draft');
    expect(document.beats.find((beat) => beat.kind === 'closing')).toMatchObject({
      text: 'Volte sempre!',
    });
  });

  it('os mesmos valores de agora passam: a região igual, o modo over_art e a origem composite', async () => {
    const world = draftSetup('draft', 3, composed());

    await world.service.update('u1', 's1', {
      expectedRevision: 3,
      region: { ...composed().region },
      mode: 'over_art',
      contextSource: 'composite',
    });

    expect(world.manager.update).toHaveBeenCalledWith(
      McSpotVersion,
      { id: 'v1' },
      expect.anything(),
    );
  });

  it('null em region, mode e contextSource vale como ausente (L-24): 200 e o documento segue com os valores de hoje', async () => {
    const world = draftSetup('draft', 3, composed());

    await world.service.update('u1', 's1', {
      expectedRevision: 3,
      region: null,
      mode: null,
      contextSource: null,
      closing: 'Volte sempre!',
    } as never);

    const document = savedDocument(world, 'draft');
    expect([document.mode, document.contextSource]).toEqual(['over_art', 'composite']);
    expect(document.region).toEqual(composed().region);
  });
});

describe('PATCH draft do spot composto: a troca de qualidade refaz a estimativa guardada (D-26)', () => {
  const economyDocument = (): SpotDocument => composed();

  it.each(['draft', 'compiled'] as const)(
    'Econômico para Premium (versão %s): art.composed.estimate.usd passa ao custo do descritor congelado na qualidade nova, e durationS não muda',
    async (status) => {
      const world = draftSetup(status, 3, economyDocument());

      await world.service.update('u1', 's1', { expectedRevision: 3, tier: 'premium' });

      const document = savedDocument(world, status);
      if (document.art.kind !== 'composed') throw new Error('o documento perdeu a arte composta');
      expect(document.tier).toBe('premium');
      expect(document.art.composed.estimate).toEqual({ usd: 2.77, durationS: 24 });
    },
  );

  it('o spot de 24 s da spec (abertura curta): Econômico de 1,24 passa a 2,56 em Premium, durationS continua 24 e produce traz composedEstimateUsd 2,56', async () => {
    const descriptor = composeDescriptorFixture();
    descriptor.speech.opening.text = 'Olá, gente!';
    const document = composedSpotDocument(descriptor);
    const world = draftSetup('draft', 3, document);

    await world.service.update('u1', 's1', { expectedRevision: 3, tier: 'premium' });

    const saved = savedDocument(world, 'draft');
    if (saved.art.kind !== 'composed') throw new Error('o documento perdeu a arte composta');
    expect(document.art.kind === 'composed' && document.art.composed.estimate).toEqual({
      usd: 1.24,
      durationS: 24,
    });
    expect(saved.art.composed.estimate).toEqual({ usd: 2.56, durationS: 24 });
    const quote = composedQuoteUsd({
      document: saved,
      operation: 'produce',
      quoteUsd: 5,
      totalMs: 24_000,
    });
    expect(quote.composedEstimateUsd).toBe(2.56);
  });

  it('o spot e o documento guardam o mesmo tier, e a cotação de produce traz o composedEstimateUsd novo', async () => {
    const world = draftSetup('draft', 3, economyDocument());

    await world.service.update('u1', 's1', { expectedRevision: 3, tier: 'premium' });

    const document = savedDocument(world, 'draft');
    const quote = composedQuoteUsd({
      document,
      operation: 'produce',
      quoteUsd: 5,
      totalMs: 24_000,
    });
    expect(quote).toMatchObject({ composedEstimateUsd: 2.77 });
  });

  it('Premium de volta para Econômico: a estimativa volta ao custo da qualidade (a conta refeita, não a primeira guardada)', async () => {
    const premium = economyDocument();
    premium.tier = 'premium';
    if (premium.art.kind === 'composed') premium.art.composed.estimate.usd = 2.77;
    const world = draftSetup('draft', 3, premium);

    await world.service.update('u1', 's1', { expectedRevision: 3, tier: 'economico' });

    const document = savedDocument(world, 'draft');
    if (document.art.kind !== 'composed') throw new Error('o documento perdeu a arte composta');
    expect(document.art.composed.estimate.usd).toBe(1.34);
  });

  it('a mesma qualidade (ou nenhuma) não mexe na estimativa guardada', async () => {
    for (const patch of [{ tier: 'economico' as const }, { closing: 'Volte sempre!' }]) {
      const world = draftSetup('draft', 3, economyDocument());

      await world.service.update('u1', 's1', { expectedRevision: 3, ...patch });

      const document = savedDocument(world, 'draft');
      if (document.art.kind !== 'composed') throw new Error('o documento perdeu a arte composta');
      expect(document.art.composed.estimate).toEqual({ usd: 1.24, durationS: 24 });
    }
  });

  it('sem número na conta (a fala do descritor passa dos 30 s): a estimativa guardada fica como estava', async () => {
    const descriptor = composeDescriptorFixture();
    descriptor.speech.opening.text = 'a'.repeat(700);
    const world = draftSetup('draft', 3, composedSpotDocument(descriptor));

    await world.service.update('u1', 's1', { expectedRevision: 3, tier: 'premium' });

    const document = savedDocument(world, 'draft');
    if (document.art.kind !== 'composed') throw new Error('o documento perdeu a arte composta');
    expect(document.tier).toBe('premium');
    expect(document.art.composed.estimate).toEqual({ usd: 1.24, durationS: 24 });
  });

  it('o descritor congelado não muda com a troca de qualidade', async () => {
    const world = draftSetup('draft', 3, economyDocument());

    await world.service.update('u1', 's1', { expectedRevision: 3, tier: 'premium' });

    const document = savedDocument(world, 'draft');
    if (document.art.kind !== 'composed') throw new Error('o documento perdeu a arte composta');
    expect(document.art.composed.descriptor).toEqual(composeDescriptorFixture());
  });
});
