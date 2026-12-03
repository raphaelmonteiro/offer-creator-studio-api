import { spotDocFixture } from '../services/spot-ops.fixture';
import { computeCompileHash } from './spot-compiled';
import type { SpotDocument } from './spot-document';
import { migrateSpotDocument } from './spot-document.migrations';

const asDocument = (doc: unknown): SpotDocument => doc as SpotDocument;

/** O `compileHash` gravado antes da migração v2 → v3 tem de continuar valendo: o `prepare` de um spot antigo não refaz TTS. */
describe('computeCompileHash e a migração v2 → v3', () => {
  const kinds = ['upload', 'chroma'] as const;

  it.each(kinds)(
    'arte %s (forma v1 do hash): o documento v2 e o migrado para v3 têm o mesmo hash',
    (kind) => {
      const v2 = spotDocFixture({ schemaVersion: 2 });
      const doc = { ...v2, art: { ...v2.art, kind } };

      expect(computeCompileHash(migrateSpotDocument(doc))).toBe(
        computeCompileHash(asDocument(doc)),
      );
    },
  );

  it('peça montada (forma v2 do hash): o documento v2 e o migrado para v3 têm o mesmo hash', () => {
    const v2 = spotDocFixture({ schemaVersion: 2 });
    const typed = {
      id: 'typed',
      kind: 'offer',
      source: 'typed',
      productId: null,
      galleryImageId: 'g',
      snapshot: { name: 'Arroz', price: '24,90', originalPrice: null, unit: null, imageUrl: null },
      spoken: 'x',
    };
    const doc = { ...v2, art: { ...v2.art, kind: 'generated' }, beats: [v2.beats[0], typed] };

    expect(computeCompileHash(migrateSpotDocument(doc))).toBe(computeCompileHash(asDocument(doc)));
  });

  it('a arte composta nunca usa a forma v1 do hash: a versão do documento conta', () => {
    const v3 = spotDocFixture({ schemaVersion: 3 });
    const composed = { ...v3, art: { ...v3.art, kind: 'composed' } };

    const hashV3 = computeCompileHash(asDocument(composed));
    const hashNext = computeCompileHash(asDocument({ ...composed, schemaVersion: 4 }));

    expect(hashV3).not.toBe(hashNext);
  });
});
