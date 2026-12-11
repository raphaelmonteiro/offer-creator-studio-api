import { near, pixelOf } from '../../modules/template-scenes/testing/scene-template-fixtures';
import { seedKitArtPng } from './spot-compose-seed-kit-art.testutil';

/**
 * O caso do cabeção faz duas varreduras de 192 leituras de pixel (cada uma gera a arte duas vezes):
 * mediu 2,0 a 2,2 s sozinho e 3,1 s com 4 workers; na suíte cheia estourou os 5 s do padrão do jest.
 */
const WIDTH_SCAN_TIMEOUT_MS = 15_000;

describe('seedKitArtPng', () => {
  const corners = async (kind: 'plain' | 'textured' | 'bobblehead') => {
    const png = await seedKitArtPng(kind);
    return Promise.all([
      pixelOf(png, 4, 4),
      pixelOf(png, 763, 4),
      pixelOf(png, 4, 1019),
      pixelOf(png, 763, 1019),
    ]);
  };

  it.each(['plain', 'bobblehead'] as const)(
    '%s tem fundo liso: os quatro cantos têm a mesma cor',
    async (kind) => {
      const [first, ...others] = await corners(kind);
      for (const corner of others) expect(near(corner, first, 2)).toBe(true);
    },
  );

  it('textured tem fundo não liso: os cantos diferem', async () => {
    const [topLeft, , , bottomRight] = await corners('textured');
    expect(near(topLeft, bottomRight, 40)).toBe(false);
  });

  it(
    'o cabeção tem a cabeça mais larga que o corpo; o kit liso, mais estreita',
    async () => {
      const wide = async (kind: 'plain' | 'bobblehead', y: number) => {
        const png = await seedKitArtPng(kind);
        const [bg] = await corners(kind);
        let count = 0;
        for (let x = 0; x < 768; x += 4) if (!near(await pixelOf(png, x, y), bg, 8)) count += 4;
        return count;
      };
      expect(await wide('bobblehead', 330)).toBeGreaterThan(450);
      expect(await wide('plain', 330)).toBeLessThan(320);
    },
    WIDTH_SCAN_TIMEOUT_MS,
  );
});
