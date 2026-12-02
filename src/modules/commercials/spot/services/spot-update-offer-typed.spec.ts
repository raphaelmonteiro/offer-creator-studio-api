import { SpotDocument } from '../domain/spot-document';
import { buildSpotDocument } from '../domain/spot-document.builder';
import { buildTypedOfferBeat } from '../domain/spot-document';
import { parseOperationParams } from '../domain/spot-operation-params';
import { layoutOfDescriptor, pieceCoverageBoxes } from '../domain/spot-piece-coverage';
import { SpotPieceDescriptor } from '../domain/spot-piece-descriptor';
import { compiledFixture } from './spot-ops.fixture';
import { estimateOperation } from './spot-quote-estimate';
import { SpotSpeechOperationService } from './spot-speech-operation.service';

const G = '22222222-2222-4222-8222-222222222222';
const BEAT = '11111111-1111-4111-8111-111111111111';
const BEAT2 = '33333333-3333-4333-8333-333333333333';

const piece: SpotPieceDescriptor = {
  layoutVersion: 1,
  background: { type: 'solid', color: '#1F4E79' },
  format: '4:5',
  client: null,
  items: [
    { galleryImageId: G, imageUrl: '/uploads/g/1.png', name: 'Arroz', price: '24,90', unit: 'kg' },
    { galleryImageId: G, imageUrl: '/uploads/g/2.png', name: 'Feijão', price: '8,50', unit: null },
  ],
};

function generatedDoc(): SpotDocument {
  const layout = layoutOfDescriptor(piece);
  const { items, ...ref } = piece;
  return buildSpotDocument({
    art: {
      assetId: 'art-1',
      widthPx: layout.widthPx,
      heightPx: layout.heightPx,
      aspectRatio: '4:5',
      hash: 'hash-1',
      source: null,
      piece: ref,
    },
    character: {
      kitId: 'k',
      bibleVersion: 1,
      bibleVersionId: 'b',
      masterViewAssetId: 'm',
      voiceId: 'v',
      voiceDelivery: null,
      lexicon: [],
      subject: 's',
      origin: 'mascot',
    },
    tier: 'economico',
    mode: 'over_art',
    contextSource: 'composite',
    products: [],
    offerBeats: items.map((it, i) => buildTypedOfferBeat([BEAT, BEAT2][i], it)),
    coverage: pieceCoverageBoxes(layout),
    region: layout.window,
    preset: 'apresenta',
  });
}

/** Spot com arte enviada e uma oferta digitada, com o cartão marcado. */
function uploadDoc(): SpotDocument {
  const base = generatedDoc();
  return {
    ...base,
    art: { ...base.art, kind: 'upload', piece: undefined },
    coverage: {
      status: 'confirmed',
      source: 'operator',
      regions: [
        {
          id: 'card',
          kind: 'photo',
          box: { x: 0.05, y: 0.05, w: 0.4, h: 0.4 },
          offerBeatId: BEAT,
          layer: { source: 'art_pixels' },
        },
      ],
    },
    region: { x: 0.55, y: 0.65, w: 0.4, h: 0.3 },
  };
}

const params = (over: Record<string, unknown>) =>
  parseOperationParams('update_offer', { offerBeatId: BEAT, ...over });
const estimate = (document: SpotDocument, over: Record<string, unknown>) =>
  estimateOperation({
    document,
    compiled: compiledFixture(18_000) as never,
    params: params(over),
    products: jest.fn() as never,
  });
const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code ?? e.code }),
  );

describe('update_offer com item digitado — forma (400)', () => {
  it('name fora de 1–60, preço fora do padrão, unidade > 20', () => {
    for (const bad of [
      { name: ' ' },
      { name: 'a'.repeat(61) },
      { price: 'abc' },
      { price: '12345' },
      { unit: 'u'.repeat(21) },
    ]) {
      expect(() => params(bad)).toThrow(expect.objectContaining({ status: 400 }));
    }
  });

  it('valores válidos passam aparados; unidade vazia limpa a unidade', () => {
    expect(params({ name: ' Arroz 2 ', price: '9.9', unit: '' })).toMatchObject({
      name: 'Arroz 2',
      price: '9.9',
      unit: '',
    });
  });

  it('beat digitado com productId e beat do catálogo com nome/preço → 400', async () => {
    const typed = await codeOf(estimate(generatedDoc(), { productId: G, price: '9' }));
    expect(typed).toEqual({ status: 400, code: 'VALIDATION_ERROR' });
    const catalogDoc = {
      ...generatedDoc(),
      beats: generatedDoc().beats.map((b) =>
        b.kind === 'offer'
          ? { ...b, source: 'catalog', productId: 'p1', galleryImageId: undefined }
          : b,
      ),
    } as unknown as SpotDocument;
    expect(await codeOf(estimate(catalogDoc, { price: '9' }))).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });
});

describe('update_offer com item digitado — regras da cotação', () => {
  it('preço novo na peça montada: cota o clipe novo (créditos) sem exigir região nem estilo', async () => {
    const out = await estimate(generatedDoc(), { price: '19,90' });
    expect(out.credits).toBeGreaterThan(0);
    expect(out.roundUsd).toBeGreaterThan(0);
    expect(out.blocked).toBeNull();
  });

  it('nome ilegível → 422; preço zero → 422 PRICE_UNREADABLE; nome e preço iguais → 422 UNCHANGED', async () => {
    expect(await codeOf(estimate(generatedDoc(), { name: 'IMG_2231.png' }))).toEqual({
      status: undefined,
      code: 'SPOT_OFFER_NAME_UNREADABLE',
    });
    expect(await codeOf(estimate(generatedDoc(), { price: '0,00' }))).toMatchObject({
      code: 'SPOT_OFFER_PRICE_UNREADABLE',
    });
    expect(await codeOf(estimate(generatedDoc(), { name: 'Arroz', price: '24.90' }))).toMatchObject(
      { code: 'SPOT_OFFER_UNCHANGED' },
    );
  });

  it('UNCHANGED traz details.source = typed (R13)', async () => {
    await expect(estimate(generatedDoc(), { name: 'Arroz', price: '24.90' })).rejects.toMatchObject(
      { details: { source: 'typed' } },
    );
  });

  it('só a unidade mudou não é mudança (UNCHANGED), nada é cotado', async () => {
    expect(await codeOf(estimate(generatedDoc(), { unit: 'pct' }))).toMatchObject({
      code: 'SPOT_OFFER_UNCHANGED',
    });
  });

  it('oferta que não é deste spot → 404 SPOT_OFFER_NOT_FOUND', async () => {
    const out = await codeOf(
      estimateOperation({
        document: generatedDoc(),
        compiled: compiledFixture(18_000) as never,
        params: parseOperationParams('update_offer', { offerBeatId: G, price: '9' }),
        products: jest.fn() as never,
      }),
    );
    expect(out).toEqual({ status: 404, code: 'SPOT_OFFER_NOT_FOUND' });
  });

  it('arte enviada com item digitado segue o caminho de hoje: sem cartão/preço marcado → SPOT_OFFER_REGION_MISSING', async () => {
    expect(await estimate(uploadDoc(), { price: '19,90' })).toBeTruthy();
    const noRegions = { ...uploadDoc(), coverage: { ...uploadDoc().coverage, regions: [] } };
    expect(await codeOf(estimate(noRegions, { price: '19,90' }))).toMatchObject({
      code: 'SPOT_OFFER_REGION_MISSING',
    });
  });
});

function setupConfirm(doc: SpotDocument) {
  const spot = { id: 's1', userId: 'u1', revision: 4, currentVersionId: 'v1' };
  const version = {
    id: 'v1',
    version: 1,
    schemaVersion: 2,
    status: 'finalized',
    compiled: compiledFixture(18_000),
    accumulatedCredits: 30,
  };
  const saved: Array<Record<string, any>> = [];
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => ({ affected: 1 });
      return qb;
    },
    findOneOrFail: async () => spot,
    create: (_e: unknown, row: Record<string, unknown>) => row,
    save: jest.fn(async (row: Record<string, any>) => {
      saved.push(row);
      return row;
    }),
    update: jest.fn(),
  };
  const pieces = {
    regenerate: jest.fn(async () => ({ assetId: 'art-2', contentHash: 'hash-2' })),
  };
  const service = new SpotSpeechOperationService(
    { transaction: (fn: (m: unknown) => unknown) => fn(manager) } as never,
    { move: jest.fn().mockResolvedValue(true) } as never,
    { publish: jest.fn() } as never,
    { findOne: jest.fn() } as never,
    { resolve: jest.fn() } as never,
    pieces as never,
  );
  const ctx = (p: Record<string, unknown>) =>
    ({
      spot,
      version,
      document: doc,
      quote: {
        id: 'q1',
        operation: 'update_offer',
        credits: 19,
        params: { offerBeatId: BEAT, ...p },
      },
      dto: { quoteId: 'q1', expectedRevision: 4 },
    }) as never;
  return { service, ctx, saved, pieces };
}

describe('update_offer com item digitado — confirmação', () => {
  it('peça montada: arte regerada com os dados novos, assetId/hash novos na versão 2, cobertura e janela iguais', async () => {
    const doc = generatedDoc();
    const { service, ctx, saved, pieces } = setupConfirm(doc);
    await expect(service.confirm(ctx({ name: 'Arroz Tio João', price: '19.9' }))).resolves.toBe(
      true,
    );
    const sent = (pieces.regenerate.mock.calls[0] as unknown as [string, SpotPieceDescriptor])[1];
    expect(sent.items[0]).toMatchObject({ name: 'Arroz Tio João', price: '19,90', unit: 'kg' });
    expect(sent.items[1]).toMatchObject({ name: 'Feijão', price: '8,50' });
    expect(sent.background).toEqual(piece.background);
    const version = saved.find((r) => r.origin === 'update_offer')!;
    expect(version.version).toBe(2);
    expect(version.ownCredits).toBe(19);
    expect(version.document.art).toMatchObject({
      assetId: 'art-2',
      hash: 'hash-2',
      kind: 'generated',
    });
    expect(version.document.coverage.regions).toEqual(doc.coverage.regions);
    expect(version.document.region).toEqual(doc.region);
    expect(version.document.beats.find((b: any) => b.id === BEAT)).toMatchObject({
      source: 'typed',
      snapshot: { name: 'Arroz Tio João', price: '19,90', unit: 'kg' },
      spoken: 'Arroz Tio João, por dezenove reais e noventa centavos',
    });
    // a versão 1 (documento de entrada) segue apontando para o PNG antigo
    expect(doc.art.assetId).toBe('art-1');
  });

  it('render falhou: erro, nenhuma versão criada nem cobrada', async () => {
    const { service, ctx, saved, pieces } = setupConfirm(generatedDoc());
    pieces.regenerate.mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: 'RENDER_UNAVAILABLE' }),
    );
    await expect(service.confirm(ctx({ price: '19,90' }))).rejects.toMatchObject({
      code: 'RENDER_UNAVAILABLE',
    });
    expect(saved).toHaveLength(0);
  });

  it('arte enviada: camadas de texto no preço (caminho de hoje), sem regerar arte', async () => {
    const { service, ctx, saved, pieces } = setupConfirm(uploadDoc());
    const upload = uploadDoc();
    const c = ctx({ price: '19,90' }) as unknown as { document: SpotDocument };
    c.document = upload;
    await service.confirm(c as never);
    expect(pieces.regenerate).not.toHaveBeenCalled();
    const version = saved.find((r) => r.origin === 'update_offer')!;
    expect(
      version.document.coverage.regions.some(
        (r: any) => r.kind === 'price' && r.layer.source === 'text',
      ),
    ).toBe(true);
  });

  it('nada a mudar na confirmação: UNCHANGED, sem render nem versão', async () => {
    const { service, ctx, saved, pieces } = setupConfirm(generatedDoc());
    await expect(service.confirm(ctx({ price: '24,90' }))).rejects.toMatchObject({
      code: 'SPOT_OFFER_UNCHANGED',
    });
    expect(pieces.regenerate).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });
});
