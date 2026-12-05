import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { TemplateScenesGcRunner } from './template-scenes-gc.runner';
import { UploadsGcService } from './uploads-gc.service';

const NOW = new Date('2026-12-04T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

/** Uma arte `video_art` de 31 dias, a única candidata da varredura. */
const asset = {
  id: 'plane-front',
  kind: 'video_art',
  createdAt: new Date(NOW.getTime() - 31 * DAY_MS),
  deletedAt: null,
  fileUrl: '/uploads/commercials/art/u1/compose-front-x.png',
  alphaUrl: null,
  posterUrl: null,
  thumbUrl: null,
  metadata: null,
};

describe('UploadsGcService: artes do spot composto (62, 1.17)', () => {
  const originalDryRun = process.env.GC_DRY_RUN;
  const queries: string[] = [];

  function service(spotRefs: string[]): UploadsGcService {
    const dataSource = {
      getRepository: () => ({
        find: async (opts: { where: Array<{ kind?: unknown }> }) =>
          opts.where.some((w) => w.kind === 'kit_candidate') ? [asset] : [],
      }),
      query: async (sql: string) => {
        queries.push(sql);
        return sql.includes('FROM mc_spot_versions') ? spotRefs.map((id) => ({ id })) : [];
      },
    };
    return new UploadsGcService(dataSource as unknown as DataSource, new ConfigService({}), {
      run: jest.fn(),
    } as unknown as TemplateScenesGcRunner);
  }

  beforeEach(() => {
    queries.length = 0;
    process.env.GC_DRY_RUN = 'true';
  });

  afterEach(() => {
    if (originalDryRun === undefined) delete process.env.GC_DRY_RUN;
    else process.env.GC_DRY_RUN = originalDryRun;
  });

  it('a consulta dos spots lê o plano da frente e a arte achatada do documento, além do plano de trás e da vista mestre', async () => {
    await service([]).runOnce(NOW);

    const [spotSql] = queries.filter((sql) => sql.includes('FROM mc_spot_versions'));
    expect(spotSql).toContain("v.document->'art'->>'assetId' = a.id::text");
    expect(spotSql).toContain("v.document->'art'->'composed'->>'foregroundAssetId' = a.id::text");
    expect(spotSql).toContain("v.document->'art'->'composed'->>'flatAssetId' = a.id::text");
    expect(spotSql).toContain("v.document->'character'->>'masterViewAssetId' = a.id::text");
  });

  it('a arte que a consulta devolve como referenciada fica; a que ela não devolve sai como video_art_unreferenced', async () => {
    const kept = await service([asset.id]).runOnce(NOW);
    const dropped = await service([]).runOnce(NOW);

    expect(kept.selectedAssets).toBe(0);
    expect(dropped.byReason).toEqual({ video_art_unreferenced: 1 });
  });
});
