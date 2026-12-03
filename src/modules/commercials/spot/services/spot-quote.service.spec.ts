import { OFFER_ID, compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotQuoteService } from './spot-quote.service';

process.env.MC_FORMATS = 'spot';

function setup(
  version: Record<string, unknown> = {},
  opts: { spentUsd?: number; product?: Record<string, unknown> | null } = {},
) {
  const spot = { id: 's1', userId: 'u1', tier: 'economico', revision: 4, currentVersionId: 'v1' };
  const row = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: 'compiled',
    rounds: 0,
    document: spotDocFixture(),
    compiled: compiledFixture(18_181),
    ...version,
  };
  const saved: Array<Record<string, any>> = [];
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: jest.fn().mockResolvedValue(spot) }],
    ['McSpotVersion', { findOneBy: jest.fn().mockResolvedValue(row) }],
    [
      'McSpotQuote',
      {
        create: (x: Record<string, unknown>) => x,
        save: jest.fn(async (x: Record<string, unknown>) => {
          saved.push(x);
          return { id: 'q1', ...x };
        }),
      },
    ],
  ]);
  const dataSource = { getRepository: (e: { name: string }) => repos.get(e.name) };
  const products = {
    findOne: jest.fn(async () => {
      if (opts.product === null) throw new Error('nao existe');
      return opts.product ?? { id: 'p1', name: 'Arroz Tio João', price: 25.9 };
    }),
  };
  const ledger = { versionSpentUsd: jest.fn().mockResolvedValue(opts.spentUsd ?? 0) };
  const service = new SpotQuoteService(dataSource as never, products as never, ledger as never);
  return { service, saved, products, ledger };
}

/** Documento com o cartão da oferta marcado (região `photo` ligada ao beat): onde o preço novo é redesenhado. */
const withCard = spotDocFixture({
  coverage: {
    status: 'confirmed',
    source: 'operator',
    regions: [
      {
        id: 'card',
        kind: 'photo',
        box: { x: 0.55, y: 0.05, w: 0.4, h: 0.45 },
        offerBeatId: OFFER_ID,
        layer: { source: 'art_pixels' },
      },
    ],
  },
});

const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => e.response?.code ?? e.code ?? e.message,
  );

describe('SpotQuoteService', () => {
  it('produce em compiled: 19 créditos, tempo estimado, nenhum US$ na resposta e cotação persistida', async () => {
    const { service, saved } = setup();
    const view = await service.quote('u1', 's1', { operation: 'produce' });
    expect(view).toMatchObject({
      quoteId: 'q1',
      operation: 'produce',
      credits: 19,
      expectedRevision: 4,
      blocked: null,
    });
    expect(view.etaSeconds).toBeGreaterThan(0);
    expect(JSON.stringify(view)).not.toMatch(/usd|Usd/);
    expect(saved[0]).toMatchObject({
      spotId: 's1',
      userId: 'u1',
      baseVersionId: 'v1',
      credits: 19,
    });
    expect(saved[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('antes do prepare: 422 SPOT_NOT_COMPILED com next=prepare; estado fora do permitido: 409', async () => {
    expect(
      await code(setup({ status: 'draft' }).service.quote('u1', 's1', { operation: 'produce' })),
    ).toBe('SPOT_NOT_COMPILED');
    expect(
      await code(
        setup({ status: 'generating' }).service.quote('u1', 's1', { operation: 'produce' }),
      ),
    ).toBe('SPOT_INVALID_STATE');
    expect(
      await code(
        setup({ status: 'compiled' }).service.quote('u1', 's1', {
          operation: 'set_preset',
          params: { preset: 'aponta' },
        }),
      ),
    ).toBe('SPOT_INVALID_STATE');
  });

  it('duração fora da faixa: 422 e nada é gravado', async () => {
    const { service, saved } = setup({ compiled: compiledFixture(34_000) });
    expect(await code(service.quote('u1', 's1', { operation: 'produce' }))).toBe(
      'SPOT_DURATION_OUT_OF_RANGE',
    );
    expect(saved).toHaveLength(0);
  });

  it('teto do tier: 200 com blocked e créditos visíveis (confirm é que recusa)', async () => {
    const prev = process.env.MC_SPOT_TIER_CEILING_ECONOMICO_USD;
    process.env.MC_SPOT_TIER_CEILING_ECONOMICO_USD = '1.00';
    try {
      const view = await setup().service.quote('u1', 's1', { operation: 'produce' });
      expect(view.blocked).toMatchObject({ code: 'SPOT_TIER_CEILING_EXCEEDED' });
      expect(view.credits).toBe(19);
    } finally {
      if (prev === undefined) delete process.env.MC_SPOT_TIER_CEILING_ECONOMICO_USD;
      else process.env.MC_SPOT_TIER_CEILING_ECONOMICO_USD = prev;
    }
  });

  it('gerar outro: 1ª e 2ª cabem; a 3ª (rounds=3) é SPOT_VERSION_CAP_REACHED sem cotação gravada', async () => {
    for (const rounds of [1, 2]) {
      const v = await setup({ status: 'in_review', rounds }).service.quote('u1', 's1', {
        operation: 'generate_another',
      });
      expect(v.credits).toBe(19);
    }
    const third = setup({ status: 'in_review', rounds: 3 });
    expect(await code(third.service.quote('u1', 's1', { operation: 'generate_another' }))).toBe(
      'SPOT_VERSION_CAP_REACHED',
    );
    expect(third.saved).toHaveLength(0);
  });

  it('rede de segurança em US$ da versão: gasto acumulado alto recusa', async () => {
    const { service } = setup({ status: 'in_review', rounds: 2 }, { spentUsd: 8.5 });
    expect(await code(service.quote('u1', 's1', { operation: 'generate_another' }))).toBe(
      'SPOT_VERSION_COST_CEILING',
    );
  });

  it('update_offer cobra o clipe novo (TTS + STT + 2 clipes), não 1 crédito', async () => {
    const { service, products } = setup({ status: 'finalized', rounds: 1, document: withCard });
    const view = await service.quote('u1', 's1', {
      operation: 'update_offer',
      params: { offerBeatId: OFFER_ID },
    });
    expect(products.findOne).toHaveBeenCalledWith('p1');
    expect(view.credits).toBeGreaterThanOrEqual(19);
    expect(view.breakdown.map((l) => l.label)).toEqual(['clip', 'speech', 'check']);
  });

  it('update_offer: oferta inexistente 404, catálogo igual 422 SPOT_OFFER_UNCHANGED, produto sumido 422', async () => {
    const finalized = { status: 'finalized', rounds: 1, document: withCard };
    expect(
      await code(
        setup(finalized).service.quote('u1', 's1', {
          operation: 'update_offer',
          params: { offerBeatId: '22222222-2222-4222-8222-222222222222' },
        }),
      ),
    ).toBe('SPOT_OFFER_NOT_FOUND');
    expect(
      await code(
        setup(finalized, { product: { id: 'p1', name: 'Arroz', price: 24.9 } }).service.quote(
          'u1',
          's1',
          {
            operation: 'update_offer',
            params: { offerBeatId: OFFER_ID },
          },
        ),
      ),
    ).toBe('SPOT_OFFER_UNCHANGED');
    expect(
      await code(
        setup(finalized, { product: null }).service.quote('u1', 's1', {
          operation: 'update_offer',
          params: { offerBeatId: OFFER_ID },
        }),
      ),
    ).toBe('SPOT_OFFER_PRODUCT_NOT_FOUND');
  });

  it('update_offer no spot composto: 422 SPOT_COMPOSED_ART_LOCKED antes de ler o catálogo, nada cotado', async () => {
    const composed = { ...withCard, art: { ...withCard.art, kind: 'composed' } };
    const { service, saved, products } = setup({
      status: 'finalized',
      rounds: 1,
      document: composed,
    });
    expect(
      await code(
        service.quote('u1', 's1', { operation: 'update_offer', params: { offerBeatId: OFFER_ID } }),
      ),
    ).toBe('SPOT_COMPOSED_ART_LOCKED');
    expect(products.findOne).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });

  it('update_offer sem região da oferta marcada: 422 SPOT_OFFER_REGION_MISSING, nada cotado', async () => {
    const { service, saved } = setup({ status: 'finalized', rounds: 1 });
    expect(
      await code(
        service.quote('u1', 's1', { operation: 'update_offer', params: { offerBeatId: OFFER_ID } }),
      ),
    ).toBe('SPOT_OFFER_REGION_MISSING');
    expect(saved).toHaveLength(0);
  });

  it('edit_script com preço no texto: 422 SPOT_TEXT_HAS_PRICE; params malformados: 400', async () => {
    const finalized = { status: 'finalized', rounds: 1 };
    expect(
      await code(
        setup(finalized).service.quote('u1', 's1', {
          operation: 'edit_script',
          params: { opening: 'Tudo por R$ 9,99 hoje' },
        }),
      ),
    ).toBe('SPOT_TEXT_HAS_PRICE');
    expect(
      await code(
        setup(finalized).service.quote('u1', 's1', { operation: 'edit_script', params: {} }),
      ),
    ).toBe('VALIDATION_ERROR');
  });

  it('set_region: 0 crédito; região sobre bloco coberto 422; mudar a forma 422', async () => {
    const doc = spotDocFixture({
      coverage: {
        status: 'confirmed',
        source: 'operator',
        regions: [
          {
            id: 'r1',
            kind: 'price',
            box: { x: 0.6, y: 0.1, w: 0.3, h: 0.1 },
            offerBeatId: OFFER_ID,
            layer: { source: 'art_pixels' },
          },
        ],
      },
    });
    const finalized = { status: 'finalized', rounds: 1, document: doc };
    const ok = await setup(finalized).service.quote('u1', 's1', {
      operation: 'set_region',
      params: { region: { x: 0, y: 0.622, w: 0.5, h: 0.378 } },
    });
    expect(ok.credits).toBe(0);
    expect(
      await code(
        setup(finalized).service.quote('u1', 's1', {
          operation: 'set_region',
          params: { region: { x: 0.5, y: 0.05, w: 0.45, h: 0.34 } },
        }),
      ),
    ).toBe('SPOT_REGION_INVALID');
    expect(
      await code(
        setup(finalized).service.quote('u1', 's1', {
          operation: 'set_region',
          params: { region: { x: 0, y: 0.5, w: 0.45, h: 0.5 } },
        }),
      ),
    ).toBe('SPOT_REGION_ASPECT_CHANGED');
  });

  it('set_region em art_as_is: janela menor que a inicial 422 CHARACTER_UNCOVERED; maior aceita (B7)', async () => {
    const finalized = { status: 'finalized', rounds: 1, document: spotDocFixture() };
    const reason = (p: Promise<unknown>) =>
      p.then(
        () => null,
        (e) => e.response?.details?.reason ?? e.details?.reason,
      );
    expect(
      await reason(
        setup(finalized).service.quote('u1', 's1', {
          operation: 'set_region',
          params: { region: { x: 0, y: 0.7, w: 0.4, h: 0.3 } },
        }),
      ),
    ).toBe('CHARACTER_UNCOVERED');
    const bigger = await setup(finalized).service.quote('u1', 's1', {
      operation: 'set_region',
      params: { region: { x: 0, y: 0.622, w: 0.5, h: 0.378 } },
    });
    expect(bigger.credits).toBe(0);
  });
});
