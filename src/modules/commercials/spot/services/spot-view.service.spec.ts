import { DataSource } from 'typeorm';
import { VoiceCatalogEntry } from '../../../../shared/voice/voice-catalog.entity';
import { buildSpotDocument } from '../domain/spot-document.builder';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotViewService } from './spot-view.service';

const doc = buildSpotDocument({
  art: {
    assetId: 'art-1',
    widthPx: 1080,
    heightPx: 1350,
    aspectRatio: '4:5',
    hash: 'h',
    source: null,
  },
  character: {
    kitId: 'k',
    bibleVersion: 2,
    bibleVersionId: 'bv',
    masterViewAssetId: 'mv-1',
    voiceId: 'eleven-voice',
    voiceDelivery: null,
    lexicon: [{ term: 'Piccin', say: 'Pitchín' }],
    subject: 'A 3D chef',
    origin: 'mascot',
  },
  tier: 'economico',
  mode: 'over_art',
  contextSource: 'art_as_is',
  products: [{ id: 'p', name: 'Arroz', price: 5 }],
  preset: 'apresenta',
});

function service() {
  const repos = new Map<unknown, unknown>([
    [McSpotCandidate, { findBy: jest.fn().mockResolvedValue([]) }],
    [
      VoiceCatalogEntry,
      { findOneBy: jest.fn().mockResolvedValue({ id: 'cat-1', name: 'Marina' }) },
    ],
  ]);
  const assets = [
    { id: 'art-1', fileUrl: 'http://cdn/uploads/art.png' },
    { id: 'mv-1', fileUrl: 'http://cdn/uploads/mv.png' },
  ];
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e) ?? { findBy: jest.fn().mockResolvedValue(assets) },
  } as unknown as DataSource;
  return new SpotViewService(dataSource);
}

const version = (over: Partial<McSpotVersion> = {}) =>
  ({
    id: 'v1',
    version: 1,
    origin: 'create',
    status: 'draft',
    document: doc,
    rounds: 0,
    ownCredits: 0,
    accumulatedCredits: 0,
    failure: null,
    chosenCandidateId: null,
    createdAt: new Date('2026-10-31T10:00:00Z'),
    finalizedAt: null,
    ...over,
  }) as McSpotVersion;

describe('SpotViewService', () => {
  it('documento sai com URLs, voz do catálogo e SEM ids de asset, voiceId real nem hash', async () => {
    const view = await service().documentView(doc, 'spot-1');
    expect(view.art.url).toBe('http://cdn/uploads/art.png');
    expect(view.character.masterViewUrl).toBe('http://cdn/uploads/mv.png');
    expect(view.character.voice).toEqual({ id: 'cat-1', name: 'Marina' });
    const json = JSON.stringify(view);
    for (const secret of ['art-1', 'mv-1', 'eleven-voice', '"hash"', 'bibleVersionId', 'assetId']) {
      expect(json).not.toContain(secret);
    }
  });

  it('peça montada: art.kind generated com a peça sem itemBeatIds; beat digitado com galleryImageId', async () => {
    const generated = {
      ...doc,
      art: {
        ...doc.art,
        kind: 'generated',
        piece: {
          layoutVersion: 1,
          background: { type: 'solid', color: '#1F4E79' },
          format: '4:5',
          client: null,
          itemBeatIds: ['b1'],
        },
      },
      beats: [
        {
          id: 'b1',
          kind: 'offer',
          source: 'typed',
          productId: null,
          galleryImageId: 'g1',
          snapshot: {
            name: 'Arroz',
            price: '5,00',
            originalPrice: null,
            unit: 'kg',
            imageUrl: '/u/a.png',
          },
          spoken: 'x',
        },
      ],
    };
    const view = await service().documentView(generated, 'spot-1');
    expect(view.art.kind).toBe('generated');
    expect(view.art.piece).toEqual({
      layoutVersion: 1,
      background: { type: 'solid', color: '#1F4E79' },
      format: '4:5',
      client: null,
    });
    expect(view.beats[0]).toMatchObject({ source: 'typed', galleryImageId: 'g1', productId: null });
  });

  it('versão: créditos (sem US$), generateAnotherLeft 5 antes e depois da rodada 0, falha em pt-BR', async () => {
    const s = service();
    expect((await s.versionView(version())).generateAnotherLeft).toBe(5);
    expect((await s.versionView(version({ rounds: 1 }))).generateAnotherLeft).toBe(5);
    expect((await s.versionView(version({ rounds: 3 }))).generateAnotherLeft).toBe(3);
    expect((await s.versionView(version({ rounds: 6 }))).generateAnotherLeft).toBe(0);
    const failed = await s.versionView(
      version({ failure: { code: 'quota', message: 'Indisponível', action: 'tentar_mais_tarde' } }),
    );
    expect(failed.failure).toEqual({
      code: 'quota',
      message: 'Indisponível',
      action: 'tentar_mais_tarde',
      retryAvailable: true,
    });
    const closed = await s.versionView(
      version({ failure: { code: 'provider_transient', message: 'x', retryAvailable: false } }),
    );
    expect(closed.failure).toMatchObject({ retryAvailable: false });
    const adjust = await s.versionView(
      version({
        failure: { code: 'spot_duration_out_of_range', message: 'x', action: 'ajustar_cena' },
      }),
    );
    expect(adjust.failure).toMatchObject({ retryAvailable: false });
    expect(JSON.stringify(failed)).not.toMatch(/usd/i);
  });

  it('SpotView aponta a versão corrente e lista as versões', async () => {
    const s = service();
    const spot = {
      id: 's',
      title: 'T',
      status: 'draft',
      revision: 1,
      tier: 'economico',
      mode: 'over_art',
      kitId: 'k',
      bibleVersion: 2,
      currentVersionId: 'v1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as McSpot;
    const view = await s.spotView(spot, [version()], null);
    expect(view).toMatchObject({
      id: 's',
      character: { kitId: 'k', bibleVersion: 2, origin: 'mascot' },
      art: { url: 'http://cdn/uploads/art.png', width: 1080, height: 1350, aspectRatio: '4:5' },
    });
    expect(view.versions).toHaveLength(1);
  });
});
