import * as sharp from 'sharp';
import { flattenComposedArt } from './spot-composed-art-flatten';
import { backPlane, frontPlane } from './spot-composed-art.testutil';

async function pixelAt(png: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * 4;
  return [...data.subarray(offset, offset + 4)];
}

describe('flattenComposedArt', () => {
  it('o card do plano da frente fica por cima do plano de trás, e o resto é a arte de trás', async () => {
    const back = await backPlane('9:16', [{ x: 200, y: 300, w: 100, h: 100, color: '#FF0000' }]);
    const front = await frontPlane('9:16', [{ x: 220, y: 320, w: 40, h: 40, color: '#FFFFFF' }]);

    const flat = await flattenComposedArt(back, front);

    expect(await pixelAt(flat, 240, 340)).toEqual([255, 255, 255, 255]);
    expect(await pixelAt(flat, 205, 305)).toEqual([255, 0, 0, 255]);
    expect(await pixelAt(flat, 10, 10)).toEqual([14, 122, 59, 255]);
    expect((await sharp(flat).metadata()).format).toBe('png');
    expect(await sharp(flat).metadata()).toMatchObject({ width: 1080, height: 1920 });
  });

  it('pixel semitransparente da frente mistura com o de trás, sem virar buraco', async () => {
    const back = await backPlane('9:16');
    const front = await frontPlane('9:16', [
      { x: 0, y: 0, w: 4, h: 4, color: '#FFFFFF', alpha: 0.5 },
    ]);

    const [r, g, b, a] = await pixelAt(await flattenComposedArt(back, front), 1, 1);

    expect([a, r > 14, r < 255, g > 122, b > 59]).toEqual([255, true, true, true, true]);
  });

  it('sem plano da frente devolve o plano de trás como veio', async () => {
    const back = await backPlane('4:5');
    expect(await flattenComposedArt(back, null)).toBe(back);
  });
});
