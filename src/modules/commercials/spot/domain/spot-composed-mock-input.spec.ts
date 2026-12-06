import { composedCharacterOf } from './spot-composed-character-of';
import { composedEngineWindow } from './spot-composed-engine-window';
import { composedMockInputOf } from './spot-composed-mock-input';
import { composedSpotDocument } from './spot-composed-document.testutil';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { HEDRA_ASPECT_RATIOS } from './spot-hedra-aspect-ratios.testutil';
const KEY = '#00B140' as const;

describe('composedMockInputOf: o que o clipe falso lê do contexto (62, 1.21)', () => {
  const document = composedSpotDocument();

  it('a razão é a da imagem do motor: a janela do retângulo do personagem (1:1 da semente, a mais estreita que deixa 20 % de folga)', () => {
    const { targetAspect } = composedCharacterOf(document)!;

    expect(composedMockInputOf(document, { keyColor: KEY }, HEDRA_ASPECT_RATIOS)).toEqual({
      keyColor: KEY,
      ratio: composedEngineWindow(targetAspect, HEDRA_ASPECT_RATIOS).ratio,
    });
    expect(composedMockInputOf(document, { keyColor: KEY }, HEDRA_ASPECT_RATIOS)?.ratio).toBe(1);
  });

  it('o retângulo do personagem de outra proporção escolhe outra razão aceita (0,8 x 0,35 da peça, proporção 1,29 → 21:9)', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').rect = { x: 0.1, y: 0.5, w: 0.8, h: 0.35 };
    const wide = composedSpotDocument(descriptor);

    expect(composedMockInputOf(wide, { keyColor: KEY }, HEDRA_ASPECT_RATIOS)?.ratio).toBeCloseTo(
      21 / 9,
      5,
    );
  });

  it('motor sem razões aceitas: a razão é 1,5 vez a proporção do retângulo, a exata, sem rótulo', () => {
    const { targetAspect } = composedCharacterOf(document)!;

    expect(composedMockInputOf(document, { keyColor: KEY }, null)?.ratio).toBeCloseTo(
      1.5 * targetAspect,
      10,
    );
  });

  it('sem `composed` no contexto o clipe segue o de sempre', () => {
    expect(composedMockInputOf(document, undefined, HEDRA_ASPECT_RATIOS)).toBeUndefined();
  });
});
