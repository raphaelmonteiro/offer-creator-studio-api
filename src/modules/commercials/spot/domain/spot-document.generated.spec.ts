import { buildSpotDocument, BuildSpotDocumentInput } from './spot-document.builder';
import { buildTypedOfferBeat, SpotDocument } from './spot-document';
import { applyDraftPatch } from './spot-draft';
import { layoutOfDescriptor, pieceCoverageBoxes } from './spot-piece-coverage';
import { SpotPieceDescriptor } from './spot-piece-descriptor';
import { validateRegion } from './spot-region';
import { assertInitialWindowCoversCharacter } from './spot-region-guard';

const UUID = '11111111-1111-4111-8111-111111111111';
const piece = (count: number, format: '4:5' | '9:16' = '4:5'): SpotPieceDescriptor => ({
  layoutVersion: 1,
  background: { type: 'solid', color: '#1F4E79' },
  format,
  client: null,
  items: Array.from({ length: count }, (_, i) => ({
    galleryImageId: UUID,
    imageUrl: `/uploads/gallery/${i}.png`,
    name: `Arroz ${i + 1}`,
    price: '24,90',
    unit: i === 0 ? 'kg' : null,
  })),
});

function input(count = 3): BuildSpotDocumentInput {
  const descriptor = piece(count);
  const layout = layoutOfDescriptor(descriptor);
  const { items, ...ref } = descriptor;
  return {
    art: {
      assetId: 'asset',
      widthPx: layout.widthPx,
      heightPx: layout.heightPx,
      aspectRatio: '4:5',
      hash: 'h',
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
    offerBeats: items.map((item, i) => buildTypedOfferBeat(`beat-${i}`, item)),
    coverage: pieceCoverageBoxes(layout),
    region: layout.window,
    preset: 'apresenta',
  };
}

describe('buildSpotDocument — peça montada', () => {
  it('art.kind generated com o descritor, cobertura layout confirmada e janela do layout', () => {
    const doc = buildSpotDocument(input(3));
    expect(doc.schemaVersion).toBe(3);
    expect(doc.art.kind).toBe('generated');
    expect(doc.art.sourceArt).toBeNull();
    expect(doc.art.piece).toEqual({
      layoutVersion: 1,
      background: { type: 'solid', color: '#1F4E79' },
      format: '4:5',
      client: null,
      itemBeatIds: ['beat-0', 'beat-1', 'beat-2'],
    });
    expect(doc.contextSource).toBe('composite');
    expect(doc.coverage).toMatchObject({ status: 'confirmed', source: 'layout' });
    expect(doc.coverage.characterBox).toBeUndefined();
    expect(doc.coverage.regions).toHaveLength(9);
    expect(doc.coverage.regions.every((r) => r.layer.source === 'art_pixels')).toBe(true);
    expect(doc.coverage.regions[0].offerBeatId).toBe('beat-0');
    expect(doc.region).toEqual(layoutOfDescriptor(piece(3)).window);
    expect(validateRegion(doc.region, doc.coverage.regions, doc.art)).toEqual([]);
  });

  it('beat digitado: fala "nome, por preço por extenso", sem a unidade e sem productId', () => {
    const doc = buildSpotDocument(input(2));
    const first = doc.beats.find((b) => b.kind === 'offer');
    expect(first).toMatchObject({
      source: 'typed',
      productId: null,
      galleryImageId: UUID,
      snapshot: { name: 'Arroz 1', price: '24,90', unit: 'kg', originalPrice: null },
      spoken: 'Arroz 1, por vinte e quatro reais e noventa centavos',
    });
    expect((first as { spoken: string }).spoken).not.toMatch(/kg/);
  });

  it('abertura e fechamento ficam nas pontas (sem preço)', () => {
    const doc = buildSpotDocument({ ...input(2), opening: 'Olha só!', closing: 'Vem pra cá!' });
    expect(doc.beats.map((b) => b.kind)).toEqual(['opening', 'offer', 'offer', 'closing']);
  });
});

describe('applyDraftPatch — peça montada', () => {
  const doc = (): SpotDocument => buildSpotDocument(input(2));

  it('ofertas e cobertura não mudam pelo PATCH (SPOT_GENERATED_ART_LOCKED)', () => {
    expect(() => applyDraftPatch(doc(), { products: [] }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_GENERATED_ART_LOCKED' }),
    );
    expect(() => applyDraftPatch(doc(), { coverage: [] }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_GENERATED_ART_LOCKED' }),
    );
  });

  it('full_frame e art_as_is são recusados; abertura e preset passam', () => {
    expect(() => applyDraftPatch(doc(), { mode: 'full_frame' }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_GENERATED_ART_MODE_UNSUPPORTED' }),
    );
    expect(() => applyDraftPatch(doc(), { contextSource: 'art_as_is' }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_GENERATED_ART_CONTEXT_INVALID' }),
    );
    const next = applyDraftPatch(doc(), { opening: 'Oi!', preset: 'comemora' }, 6);
    expect(next.beats[0]).toMatchObject({ kind: 'opening', text: 'Oi!' });
  });

  it('região sobre a grade segue recusada com SPOT_REGION_INVALID', () => {
    expect(() => applyDraftPatch(doc(), { region: { x: 0.1, y: 0.1, w: 0.4, h: 0.3 } }, 6)).toThrow(
      expect.objectContaining({ code: 'SPOT_REGION_INVALID' }),
    );
  });
});

describe('região da peça montada (D52/D53/D54 não se aplicam)', () => {
  it('sem caixa do personagem e sem CHARACTER_UNCOVERED, qualquer janela livre vale', () => {
    const doc = buildSpotDocument(input(2));
    expect(doc.coverage.characterBox).toBeUndefined();
    const elsewhere = { x: 0.52, y: 0.62, w: 0.4, h: 0.3 };
    expect(() => assertInitialWindowCoversCharacter(doc, elsewhere)).not.toThrow();
    expect(validateRegion(elsewhere, doc.coverage.regions, doc.art)).toEqual([]);
  });
});
