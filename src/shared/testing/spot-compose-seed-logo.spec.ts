import { near, pixelOf, Rgb } from '../../modules/template-scenes/testing/scene-template-fixtures';
import { BOM_PRECO_GREEN, BOM_PRECO_RED, bomPrecoLogoPng } from './spot-compose-seed-logo.testutil';

const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

describe('bomPrecoLogoPng', () => {
  it('a faixa é #166534 e o selo é #D7261E', async () => {
    const png = await bomPrecoLogoPng();
    expect(near(await pixelOf(png, 300, 8), rgbOf(BOM_PRECO_GREEN), 3)).toBe(true);
    expect(near(await pixelOf(png, 120, 60), rgbOf(BOM_PRECO_RED), 3)).toBe(true);
  });
});
