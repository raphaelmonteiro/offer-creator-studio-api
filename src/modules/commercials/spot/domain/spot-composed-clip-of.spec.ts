import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composedSpotDocument } from './spot-composed-document.testutil';
import { composedClipOf } from './spot-composed-clip-of';

describe('composedClipOf: o ClipContext.composed de um candidato (62, 1.9)', () => {
  it('com a cor-chave guardada com as entradas da rodada: { keyColor, framing do bloco do personagem }', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').framing = 'edge_cut';

    expect(composedClipOf(composedSpotDocument(descriptor), { keyColor: '#0047BB' })).toEqual({
      keyColor: '#0047BB',
      framing: 'edge_cut',
    });
  });

  it.each([null, {}])(
    'antes de a rodada montar a entrada (%p) ainda não há cor-chave: undefined',
    (saved) => {
      expect(composedClipOf(composedSpotDocument(), saved)).toBeUndefined();
    },
  );

  it.each(['upload', 'chroma', 'generated'] as const)(
    'arte %s: undefined, o clipe sai MP4 sem matte nem veto, como hoje',
    (kind) => {
      const document = composedSpotDocument();
      document.art.kind = kind;

      expect(composedClipOf(document, { keyColor: '#00B140' })).toBeUndefined();
    },
  );
});
