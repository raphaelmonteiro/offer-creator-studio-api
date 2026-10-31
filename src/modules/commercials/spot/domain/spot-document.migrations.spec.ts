import { migrateSpotDocument, SpotDocumentMigration } from './spot-document.migrations';

describe('migrateSpotDocument', () => {
  it('documento v1 atual passa intacto', () => {
    const doc = { schemaVersion: 1, tier: 'economico' };
    expect(migrateSpotDocument(doc)).toBe(doc);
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
    expect(() => migrateSpotDocument({ schemaVersion: 9 })).toThrow(/não suportada/);
    expect(() => migrateSpotDocument({})).toThrow(/não suportada/);
    expect(() => migrateSpotDocument({ schemaVersion: 1 }, 2, {})).toThrow(/Sem migração/);
    expect(() => migrateSpotDocument(null)).toThrow(/ilegível/);
  });
});
