import { spotDocFixture } from '../services/spot-ops.fixture';
import { composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import type { SpotComposedArt } from './spot-composed-art';
import { migrateSpotDocument, SpotDocumentMigration } from './spot-document.migrations';

describe('migrateSpotDocument', () => {
  it('documento v3 atual passa intacto', () => {
    const doc = { schemaVersion: 3, tier: 'economico' };
    expect(migrateSpotDocument(doc)).toBe(doc);
  });

  describe('v1 → v2', () => {
    const v1 = () => ({
      schemaVersion: 1,
      art: { kind: 'upload', assetId: 'a', sourceArt: null },
      beats: [
        { id: 'o', kind: 'opening', text: 'Oi' },
        { id: 'p', kind: 'offer', productId: 'p1', snapshot: { name: 'Arroz' }, spoken: 'x' },
      ],
      region: { x: 0, y: 0.6, w: 0.4, h: 0.4 },
    });

    it('marca os beats de oferta como catalog e não perde nada', () => {
      const out = migrateSpotDocument(v1());
      expect(out.schemaVersion).toBe(3);
      expect(out.beats).toEqual([
        { id: 'o', kind: 'opening', text: 'Oi' },
        {
          id: 'p',
          kind: 'offer',
          source: 'catalog',
          productId: 'p1',
          snapshot: { name: 'Arroz' },
          spoken: 'x',
        },
      ]);
      expect(out.art.kind).toBe('upload');
      expect(out.region).toEqual(v1().region);
    });

    it('não muta a entrada', () => {
      const input = v1();
      migrateSpotDocument(input);
      expect(input).toEqual(v1());
    });

    it('beat que já tem source (typed) não é tocado', () => {
      const input = { ...v1(), beats: [{ id: 't', kind: 'offer', source: 'typed' }] };
      expect(migrateSpotDocument(input).beats).toEqual([
        { id: 't', kind: 'offer', source: 'typed' },
      ]);
    });
  });

  it('encadeia migrações explícitas até a versão alvo', () => {
    const migrations: Record<number, SpotDocumentMigration> = {
      1: (d) => ({ ...d, mode: 'over_art' }),
      2: (d) => ({ ...d, extra: true }),
    };
    expect(migrateSpotDocument({ schemaVersion: 1, tier: 'x' }, 3, migrations)).toEqual({
      schemaVersion: 3,
      tier: 'x',
      mode: 'over_art',
      extra: true,
    });
  });

  it('versão futura, ausente ou sem migração lança erro legível', () => {
    expect(() => migrateSpotDocument({ schemaVersion: 4 })).toThrow(/não suportada/);
    expect(() => migrateSpotDocument({})).toThrow(/não suportada/);
    expect(() => migrateSpotDocument({ schemaVersion: 1 }, 2, {})).toThrow(/Sem migração/);
    expect(() => migrateSpotDocument(null)).toThrow(/ilegível/);
  });
});

describe('migrateSpotDocument — v2 → v3 (art.kind composed)', () => {
  const v2 = () => spotDocFixture({ schemaVersion: 2 }) as unknown as Record<string, unknown>;
  const withoutVersion = ({ schemaVersion: _version, ...rest }: Record<string, unknown>) => rest;

  it('a fixture v2 é lida com os mesmos campos, só com a versão nova, sem mutar a entrada', () => {
    const input = v2();
    const out = migrateSpotDocument(input);

    expect(out.schemaVersion).toBe(3);
    expect(withoutVersion(out as unknown as Record<string, unknown>)).toEqual(withoutVersion(v2()));
    expect(input).toEqual(v2());
  });

  it('a fixture v1 passa pelas duas migrações e chega à v3 com os campos da v2', () => {
    const v1 = { ...v2(), schemaVersion: 1 };

    const out = migrateSpotDocument(v1) as unknown as Record<string, unknown>;

    expect(out.schemaVersion).toBe(3);
    expect(withoutVersion(out)).toEqual(withoutVersion(v2()));
  });

  it('um documento v3 composto é lido igual, com todos os campos de art.composed', () => {
    const composed: SpotComposedArt = {
      draftId: '11111111-1111-4111-8111-111111111111',
      descriptor: composeDescriptorFixture(),
      descriptorHash: 'a'.repeat(64),
      foregroundAssetId: '22222222-2222-4222-8222-222222222222',
      flatAssetId: '33333333-3333-4333-8333-333333333333',
      estimate: { usd: 2.44, durationS: 24 },
    };
    const base = v2() as { art: Record<string, unknown> };
    const doc = { ...base, schemaVersion: 3, art: { ...base.art, kind: 'composed', composed } };

    const out = migrateSpotDocument(doc);

    expect(out).toBe(doc);
    expect(out.art.kind).toBe('composed');
    expect(out.art.composed).toEqual(composed);
  });

  it('a versão 4 é recusada', () => {
    expect(() => migrateSpotDocument({ ...v2(), schemaVersion: 4 })).toThrow(/não suportada: 4/);
  });
});
