import { migrateSpotDocument, SpotDocumentMigration } from './spot-document.migrations';

describe('migrateSpotDocument', () => {
  it('documento v2 atual passa intacto', () => {
    const doc = { schemaVersion: 2, tier: 'economico' };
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
      expect(out.schemaVersion).toBe(2);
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
    expect(() => migrateSpotDocument({ schemaVersion: 3 })).toThrow(/não suportada/);
    expect(() => migrateSpotDocument({})).toThrow(/não suportada/);
    expect(() => migrateSpotDocument({ schemaVersion: 1 }, 2, {})).toThrow(/Sem migração/);
    expect(() => migrateSpotDocument(null)).toThrow(/ilegível/);
  });
});
