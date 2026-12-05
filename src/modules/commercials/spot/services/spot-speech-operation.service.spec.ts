import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { OFFER_ID, compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotSpeechOperationService } from './spot-speech-operation.service';

process.env.MC_FORMATS = 'spot';

type Row = Record<string, any>;

const card = {
  id: 'card',
  kind: 'photo',
  box: { x: 0.55, y: 0.05, w: 0.4, h: 0.45 },
  offerBeatId: OFFER_ID,
  layer: { source: 'art_pixels' },
};

function setup(opts: { product?: Row | null; claim?: number } = {}) {
  const spot = { id: 's1', userId: 'u1', revision: 4, currentVersionId: 'v1' };
  const version = {
    id: 'v1',
    version: 1,
    schemaVersion: 1,
    status: 'finalized',
    compiled: compiledFixture(18_000),
    accumulatedCredits: 30,
  };
  const saved: Array<[string, Row]> = [];
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => ({ affected: opts.claim ?? 1 });
      return qb;
    },
    findOneOrFail: async () => spot,
    create: (e: { name: string }, row: Row) => ({ __e: e.name, ...row }),
    save: jest.fn(async (row: Row) => {
      saved.push([row.__e, row]);
      return row;
    }),
    update: jest.fn(),
  };
  const dataSource = { transaction: (fn: (m: unknown) => unknown) => fn(manager) };
  const moves: Row[] = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const queue = { publish: jest.fn() };
  const products = {
    findOne: jest.fn(async () => {
      if (opts.product === null) throw new Error('sumiu');
      return opts.product ?? { id: 'p1', name: 'Arroz', price: 19.9 };
    }),
  };
  const providers = { resolve: jest.fn() };
  const service = new SpotSpeechOperationService(
    dataSource as never,
    state as never,
    queue as never,
    products as never,
    providers as never,
    { regenerate: jest.fn() } as never,
  );
  const ctx = (
    operation: string,
    params: Row,
    document = spotDocFixture({
      coverage: { status: 'confirmed', source: 'operator', regions: [card] },
    }),
  ) =>
    ({
      spot,
      version,
      document,
      quote: { id: 'q1', operation, credits: 19, params },
      dto: { quoteId: 'q1', expectedRevision: 4 },
    }) as never;
  return { service, ctx, saved, moves, queue, providers, products };
}

const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code ?? e.code, details: e.details }),
  );

describe('SpotSpeechOperationService', () => {
  it('update_offer: versão N+1 em compiling, créditos da cotação, preço novo relido do catálogo e job de compilação', async () => {
    const { service, ctx, saved, moves, queue, providers } = setup();
    await expect(service.confirm(ctx('update_offer', { offerBeatId: OFFER_ID }))).resolves.toBe(
      true,
    );
    const version = saved.find(([e]) => e === 'McSpotVersion')![1];
    expect(version).toMatchObject({
      version: 2,
      origin: 'update_offer',
      status: 'draft',
      ownCredits: 19,
      accumulatedCredits: 49,
      compiled: null,
      rounds: 0,
    });
    const beat = version.document.beats.find((b: Row) => b.id === OFFER_ID);
    expect(beat.snapshot.price).toBe('19,90');
    expect(
      version.document.coverage.regions.some(
        (r: Row) => r.kind === 'price' && r.layer.source === 'text',
      ),
    ).toBe(true);
    expect(moves).toEqual([expect.objectContaining({ from: 'draft', to: 'compiling' })]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      expect.objectContaining({ kind: 'compile' }),
      expect.anything(),
    );
    expect(providers.resolve).toHaveBeenCalledTimes(1);
  });

  it('update_offer no spot composto: 422 SPOT_COMPOSED_ART_LOCKED, sem catálogo, sem versão e sem job', async () => {
    const { service, ctx, saved, queue, products } = setup();
    const base = spotDocFixture();
    const composed = spotDocFixture({ art: { ...base.art, kind: 'composed' } });
    expect(
      await fail(service.confirm(ctx('update_offer', { offerBeatId: OFFER_ID }, composed))),
    ).toMatchObject({ code: 'SPOT_COMPOSED_ART_LOCKED', details: { field: 'offers' } });
    expect(products.findOne).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('edit_script: troca só o texto pedido e cobra a cotação; texto com preço é recusado antes de criar nada', async () => {
    const ok = setup();
    await ok.service.confirm(ctx0(ok, 'edit_script', { opening: 'Boas ofertas hoje!' }));
    const version = ok.saved.find(([e]) => e === 'McSpotVersion')![1];
    expect(version.origin).toBe('edit_script');
    expect(version.document.beats[0].text).toBe('Boas ofertas hoje!');
    const bad = setup();
    expect(
      await fail(bad.service.confirm(ctx0(bad, 'edit_script', { opening: 'Tudo por R$ 9,99' }))),
    ).toMatchObject({ code: 'SPOT_TEXT_HAS_PRICE' });
    expect(bad.saved).toHaveLength(0);
  });

  it('catálogo igual ao snapshot ou produto sumido: recusa sem criar versão nem cobrar', async () => {
    const same = setup({ product: { id: 'p1', name: 'Arroz', price: 24.9 } });
    expect(
      await fail(same.service.confirm(ctx0(same, 'update_offer', { offerBeatId: OFFER_ID }))),
    ).toMatchObject({
      code: 'SPOT_OFFER_UNCHANGED',
      details: { source: 'catalog' },
    });
    const gone = setup({ product: null });
    expect(
      await fail(gone.service.confirm(ctx0(gone, 'update_offer', { offerBeatId: OFFER_ID }))),
    ).toMatchObject({
      code: 'SPOT_OFFER_PRODUCT_NOT_FOUND',
    });
    expect(same.saved).toHaveLength(0);
    expect(gone.saved).toHaveLength(0);
  });

  it('confirmDocument com o gancho do uso único: roda depois de a cotação ser consumida e antes da versão; se lança, nada é criado', async () => {
    const ok = setup();
    const order: string[] = [];
    const document = composedSpotDocument();
    await ok.service.confirmDocument(
      ctx0(ok, 'update_offer', { offerBeatId: OFFER_ID }),
      document,
      async () => {
        order.push(`gancho, ${ok.saved.length} versões salvas`);
      },
    );
    expect(order).toEqual(['gancho, 0 versões salvas']);
    expect(ok.saved.some(([e]) => e === 'McSpotVersion')).toBe(true);

    const refused = setup();
    expect(
      await fail(
        refused.service.confirmDocument(
          ctx0(refused, 'update_offer', { offerBeatId: OFFER_ID }),
          document,
          async () => {
            throw Object.assign(new Error('usada'), { code: 'SPOT_COMPOSED_ART_USED' });
          },
        ),
      ),
    ).toMatchObject({ code: 'SPOT_COMPOSED_ART_USED' });
    expect(refused.saved).toHaveLength(0);
    expect(refused.queue.publish).not.toHaveBeenCalled();
  });

  it('perdeu a corrida da cotação: false, sem versão e sem job (nunca cobra duas vezes)', async () => {
    const { service, ctx, saved, queue } = setup({ claim: 0 });
    await expect(service.confirm(ctx('edit_script', { closing: 'Volte sempre!' }))).resolves.toBe(
      false,
    );
    expect(saved).toHaveLength(0);
    expect(queue.publish).not.toHaveBeenCalled();
  });
});

function ctx0(h: ReturnType<typeof setup>, op: string, params: Row) {
  return h.ctx(op, params);
}
