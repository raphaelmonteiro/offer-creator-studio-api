import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composedSpotDocument } from './spot-composed-document.testutil';
import { composedCharacterOf } from './spot-composed-character-of';

describe('composedCharacterOf: o personagem do spot composto como o motor o pede (62, 1.9)', () => {
  it('inteiro: enquadramento, sem linha de corte e a proporção do retângulo da peça em px (9:16, 1080 × 1920)', () => {
    const document = composedSpotDocument();

    expect(composedCharacterOf(document)).toEqual({
      framing: 'full',
      cutRatio: null,
      targetAspect: (0.17 * 1080) / (0.18 * 1920),
    });
  });

  it('busto e meio corpo levam a linha do corte; edge_cut leva a proporção do retângulo que ele ocupa', () => {
    const descriptor = composeDescriptorFixture();
    const character = composeBlock(descriptor, 'character');
    character.framing = 'bust';
    character.cut = { ratio: 0.55, touches: { kind: 'piece_edge', edge: 'bottom' } };
    character.rect = { x: 0.1, y: 0.7, w: 0.5, h: 0.3 };

    expect(composedCharacterOf(composedSpotDocument(descriptor))).toEqual({
      framing: 'bust',
      cutRatio: 0.55,
      targetAspect: (0.5 * 1080) / (0.3 * 1920),
    });
  });

  it('usa o tamanho do formato do documento: 4:5 muda a proporção para o mesmo retângulo', () => {
    const descriptor = composeDescriptorFixture();
    descriptor.format = '4:5';
    const document = composedSpotDocument(descriptor);

    const { targetAspect } = composedCharacterOf(document) as { targetAspect: number };

    expect(targetAspect).toBeCloseTo(
      (0.17 * document.art.widthPx) / (0.18 * document.art.heightPx),
      10,
    );
    expect(targetAspect).not.toBeCloseTo((0.17 * 1080) / (0.18 * 1920), 3);
  });

  it.each(['upload', 'chroma', 'generated'] as const)(
    'arte %s: undefined, a entrada do motor é a de hoje',
    (kind) => {
      const document = composedSpotDocument();
      document.art.kind = kind;

      expect(composedCharacterOf(document)).toBeUndefined();
    },
  );

  it('spot composto sem o bloco do personagem no descritor: erro (a criação sempre o exige)', () => {
    const document = composedSpotDocument(composeDescriptorFixture());
    if (document.art.kind === 'composed') {
      document.art.composed.descriptor.blocks = document.art.composed.descriptor.blocks.filter(
        (block) => block.type !== 'character',
      );
    }

    expect(() => composedCharacterOf(document)).toThrow('sem o bloco do personagem');
  });
});
