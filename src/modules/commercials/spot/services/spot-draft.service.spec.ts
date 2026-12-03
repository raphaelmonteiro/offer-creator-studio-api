import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotDraftService } from './spot-draft.service';
import { assertWindowCoversInitial } from '../domain/spot-region-guard';
import { isRegionScaleCompatible } from '../domain/spot-region';
import type { SpotBox } from '../domain/spot-document';

const document = {
  schemaVersion: 1,
  art: {
    kind: 'upload',
    assetId: 'a',
    sourceArt: null,
    widthPx: 1080,
    heightPx: 1350,
    aspectRatio: '4:5',
    hash: 'h',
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
  contextSource: 'art_as_is',
  region: { x: 0, y: 0, w: 0.45, h: 0.34 },
  coverage: {
    status: 'confirmed',
    source: 'operator',
    regions: [
      {
        id: 'cp',
        kind: 'price',
        box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
        offerBeatId: null,
        layer: { source: 'art_pixels' },
      },
    ],
  },
  beats: [
    {
      id: 'o1',
      kind: 'offer',
      productId: 'p1',
      snapshot: { name: 'Arroz', price: '5,89', originalPrice: null, unit: null, imageUrl: null },
      spoken: 'x',
    },
  ],
  plan: { preset: 'apresenta', candidatesPerRound: 2 },
  coverageMoments: [],
  finish: {
    vignette: false,
    backgroundPreset: 'none',
    channel: null,
    music: false,
    captions: false,
  },
};

function setup(status: string, revision = 3, doc: unknown = document) {
  const spot = { id: 's1', userId: 'u1', currentVersionId: 'v1', revision };
  const version = { id: 'v1', spotId: 's1', version: 1, status, document: doc };
  const repos = new Map<unknown, unknown>([
    [McSpot, { findOneBy: jest.fn().mockResolvedValue(spot) }],
    [McSpotVersion, { findOneBy: jest.fn().mockResolvedValue(version) }],
  ]);
  const affected = { affected: 1 };
  const qb: Record<string, unknown> = {};
  for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
  qb.execute = async () => affected;
  const stored = { present: false, box: null as unknown };
  const manager = {
    createQueryBuilder: () => qb,
    update: jest.fn(),
    query: jest.fn(async () => [stored]),
  };
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const state = { move: jest.fn().mockResolvedValue(true) };
  const commercials = { appendEvent: jest.fn() };
  const views = { load: jest.fn().mockResolvedValue({ ok: true }) };
  const products = { findOne: jest.fn() };
  const service = new SpotDraftService(
    dataSource as never,
    products as never,
    state as never,
    commercials as never,
    views as never,
  );
  return { service, state, manager, affected, commercials, stored, products };
}

beforeAll(() => {
  process.env.MC_FORMATS = 'spot';
});
afterAll(() => {
  delete process.env.MC_FORMATS;
});

describe('SpotDraftService', () => {
  const free = { x: 0.5, y: 0.7, w: 0.4, h: 0.3 };

  it('draft: grava o documento por CAS de revisão e registra o evento', async () => {
    const { service, manager, commercials } = setup('draft');
    await service.update('u1', 's1', { expectedRevision: 3, region: free });
    expect(manager.update).toHaveBeenCalledWith(
      McSpotVersion,
      { id: 'v1' },
      expect.objectContaining({ document: expect.objectContaining({ region: free }) }),
    );
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'draft_updated' }),
    );
  });

  it('spot composto: offers e coverage são 422 SPOT_COMPOSED_ART_LOCKED antes de ler o catálogo, e nada é gravado', async () => {
    const composed = { ...document, art: { ...document.art, kind: 'composed' } };
    for (const [patch, field] of [
      [{ offers: [{ productId: 'p9' }] }, 'offers'],
      [{ coverage: { regions: [] } }, 'coverage'],
    ] as const) {
      const { service, manager, products } = setup('draft', 3, composed);
      await expect(
        service.update('u1', 's1', { expectedRevision: 3, ...patch } as never),
      ).rejects.toMatchObject({
        status: 422,
        response: { code: 'SPOT_COMPOSED_ART_LOCKED', details: { field } },
      });
      expect(products.findOne).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    }
  });

  it('compiled: volta a draft (compiled limpo) pela máquina de estados', async () => {
    const { service, state } = setup('compiled');
    await service.update('u1', 's1', { expectedRevision: 3, region: free });
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'compiled',
        to: 'draft',
        expectedRevision: 3,
        patch: expect.objectContaining({ compiled: null, compileHash: null }),
      }),
    );
  });

  it('revisão velha: 409 REVISION_CONFLICT sem gravar nada', async () => {
    const { service, manager } = setup('draft', 5);
    await expect(
      service.update('u1', 's1', { expectedRevision: 3, region: free }),
    ).rejects.toMatchObject({
      response: { code: 'REVISION_CONFLICT', details: { currentRevision: 5 } },
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('perdeu a corrida do CAS: 409 e o documento não é gravado', async () => {
    const { service, manager, affected } = setup('draft');
    affected.affected = 0;
    await expect(
      service.update('u1', 's1', { expectedRevision: 3, region: free }),
    ).rejects.toMatchObject({
      response: { code: 'REVISION_CONFLICT' },
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('estado fora de draft/compiled: 409 SPOT_INVALID_STATE', async () => {
    const { service } = setup('generating');
    await expect(
      service.update('u1', 's1', { expectedRevision: 3, region: free }),
    ).rejects.toMatchObject({
      response: { code: 'SPOT_INVALID_STATE' },
    });
  });

  it('região sobre o preço: 422 e nada gravado', async () => {
    const { service, manager } = setup('draft');
    await expect(
      service.update('u1', 's1', {
        expectedRevision: 3,
        region: { x: 0.45, y: 0.45, w: 0.3, h: 0.3 },
      }),
    ).rejects.toMatchObject({ response: { code: 'SPOT_REGION_INVALID' } });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('region/validate: sem custo e sem gravar; usa a cobertura enviada quando houver', async () => {
    const { service, manager } = setup('draft');
    const bad = await service.validate('u1', 's1', {
      region: { x: 0.45, y: 0.45, w: 0.3, h: 0.3 },
    });
    expect(bad).toMatchObject({
      valid: false,
      issues: [{ code: 'REGION_OVERLAPS_COVERED', coveredId: 'cp' }],
    });
    const ok = await service.validate('u1', 's1', {
      region: { x: 0.45, y: 0.45, w: 0.3, h: 0.3 },
      coverage: [],
    });
    expect(ok).toEqual({
      valid: true,
      issues: [],
      warnings: ['CHARACTER_BOX_UNKNOWN'],
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  describe('region/validate com a caixa do personagem (B8, D53)', () => {
    const withBox = (characterBox: unknown) => ({
      ...document,
      coverage: { ...document.coverage, characterBox },
    });
    const box = { x: 0.02, y: 0.02, w: 0.5, h: 0.4 };

    it('janela que deixa parte do personagem de fora: 200 valid:false com issue e suggested', async () => {
      const { service } = setup('draft', 3, withBox(box));
      const out = await service.validate('u1', 's1', { region: { x: 0, y: 0, w: 0.47, h: 0.34 } });
      expect(out).toMatchObject({
        valid: false,
        warnings: [],
        issues: [
          {
            reason: 'CHARACTER_UNCOVERED',
            message:
              'A janela precisa cobrir todo o personagem da arte (inclusive o que ele segura).',
            characterBox: box,
            requested: { x: 0, y: 0, w: 0.47, h: 0.34 },
            suggested: { x: 0, y: 0, w: 0.56, h: 0.46 },
          },
        ],
      });
    });

    it('janela que cobre a caixa: válida, sem aviso', async () => {
      const { service } = setup('draft', 3, withBox(box));
      await expect(
        service.validate('u1', 's1', { region: { x: 0, y: 0, w: 0.56, h: 0.46 } }),
      ).resolves.toEqual({ valid: true, issues: [], warnings: [] });
    });

    it('detecção sem personagem (null): não bloqueia e avisa CHARACTER_BOX_UNKNOWN', async () => {
      const { service } = setup('draft', 3, withBox(null));
      await expect(
        service.validate('u1', 's1', { region: { x: 0, y: 0, w: 0.47, h: 0.34 } }),
      ).resolves.toEqual({ valid: true, issues: [], warnings: ['CHARACTER_BOX_UNKNOWN'] });
    });

    it('PATCH concorrente não apaga a caixa gravada depois da leitura (R79)', async () => {
      const { service, manager, stored } = setup('draft', 3, document);
      stored.present = true;
      stored.box = box;
      await service.update('u1', 's1', { expectedRevision: 3, region: free });
      expect(manager.update).toHaveBeenCalledWith(
        McSpotVersion,
        { id: 'v1' },
        expect.objectContaining({
          document: expect.objectContaining({
            coverage: expect.objectContaining({ characterBox: box }),
          }),
        }),
      );
    });

    it('janela com outro problema ainda avisa CHARACTER_BOX_UNKNOWN (R81)', async () => {
      const { service } = setup('draft', 3, document);
      const out = await service.validate('u1', 's1', {
        region: { x: 0.45, y: 0.45, w: 0.3, h: 0.3 },
      });
      expect(out.valid).toBe(false);
      expect(out.warnings).toEqual(['CHARACTER_BOX_UNKNOWN']);
    });

    it('vídeo entregue: aplica a caixa (D53) e conter a região inicial (D52), sem campos fora do contrato', async () => {
      const finalized = { ...withBox(box), region: { x: 0, y: 0, w: 0.56, h: 0.46 } };
      const { service } = setup('finalized', 3, finalized);
      const out = await service.validate('u1', 's1', {
        region: { x: 0.1, y: 0.1, w: 0.4, h: 0.3 },
      });
      expect(out.valid).toBe(false);
      expect(out.issues).toHaveLength(2);
      expect(
        out.issues.map((i) => ('characterBox' in i ? 'box' : 'initial' in i ? 'init' : '?')),
      ).toEqual(['box', 'init']);
      for (const issue of out.issues) expect(issue).not.toHaveProperty('blocks');
    });

    it('vídeo entregue: o suggested da caixa mantém a proporção e passa no set_region (R87)', async () => {
      const initial = { x: 0, y: 0, w: 0.45, h: 0.34 };
      const { service } = setup('finalized', 3, withBox(box));
      const out = await service.validate('u1', 's1', { region: { x: 0, y: 0, w: 0.47, h: 0.36 } });
      const issue = out.issues.find((i) => 'characterBox' in i) as { suggested: SpotBox | null };
      expect(issue.suggested).not.toBeNull();
      expect(isRegionScaleCompatible(initial, issue.suggested as SpotBox, document.art)).toBe(true);
      expect(() =>
        assertWindowCoversInitial(withBox(box) as never, issue.suggested as SpotBox, initial),
      ).not.toThrow();
    });

    it('rascunho (PATCH draft) continua isento', async () => {
      const { service, manager } = setup('draft', 3, withBox(box));
      await service.update('u1', 's1', {
        expectedRevision: 3,
        region: { x: 0.5, y: 0.7, w: 0.4, h: 0.3 },
      });
      expect(manager.update).toHaveBeenCalled();
    });
  });
});
