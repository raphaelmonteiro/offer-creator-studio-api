import * as sharp from 'sharp';
import { SpotModelFacingService } from './spot-model-facing.service';
import {
  facingDocument,
  facingPixel,
  makeFacingArt,
  makeFacingFigure,
} from './spot-model-facing.testutil';
import type { SpotComposedCharacter } from '../domain/spot-composed-character';

/** Razões que a Hedra aceita (design do spot-ator-unico, 8.1). */
const HEDRA = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'];
const KEY_GREEN = [0, 177, 64];
const KEY_BLUE = [0, 71, 187];

async function build(
  composedCharacter: SpotComposedCharacter | undefined,
  options: {
    aspectRatios?: string[] | null;
    figure?: Buffer | null;
  } = {},
) {
  const figure = options.figure === undefined ? await makeFacingFigure() : options.figure;
  return new SpotModelFacingService().build({
    art: await makeFacingArt(),
    document: facingDocument(),
    aspectRatios: options.aspectRatios === undefined ? HEDRA : options.aspectRatios,
    ...(figure ? { characterCutout: figure } : {}),
    ...(composedCharacter ? { composedCharacter } : {}),
  });
}

const bust = (targetAspect: number): SpotComposedCharacter => ({
  framing: 'bust',
  cutRatio: 0.5,
  targetAspect,
});
const full: SpotComposedCharacter = { framing: 'full', cutRatio: null, targetAspect: 0.5 };

describe('SpotModelFacingService com composedCharacter (D-17)', () => {
  it('busto de proporção 0,9: imagem 16:9 sobre #00B140, figura cortada na linha, encostada embaixo e a 90 % da altura, centrada', async () => {
    const result = await build(bust(0.9));
    const meta = await sharp(result.image).metadata();
    // A figura de teste cortada em 0,5 tem 60 × 80 px: a imagem 16:9 é a menor em que ela ocupa 90 % da altura (89 px).
    expect([meta.width, meta.height]).toEqual([158, 89]);
    expect([result.width, result.height, result.aspectRatio]).toEqual([158, 89, '16:9']);
    expect(result.figureBox).toEqual({ x: 49, y: 9, width: 60, height: 80 });
    expect(result.keyColor).toBe('#00B140');
    expect(result.maskedBoxes).toEqual([]);
    expect(await facingPixel(result.image, 2, 2)).toEqual(KEY_GREEN);
    expect(await facingPixel(result.image, 79, 88)).toEqual([160, 32, 32]); // a linha do corte, na borda de baixo
    expect(await facingPixel(result.image, 79, 8)).toEqual(KEY_GREEN); // logo acima da cabeça
    expect(await facingPixel(result.image, 79, 9)).toEqual([217, 160, 102]); // o alto da cabeça
  });

  it('inteiro: a figura toda de pé a 90 % da altura, com a base na borda de baixo', async () => {
    const result = await build(full, { aspectRatios: ['1:1'] });
    expect(result.figureBox).toEqual({ x: 49, y: 18, width: 80, height: 160 });
    expect([result.width, result.height]).toEqual([178, 178]);
    expect(await facingPixel(result.image, 89, 177)).toEqual([160, 32, 32]); // o pé, na última linha
  });

  it('cortado na borda manda a figura inteira, igual ao inteiro', async () => {
    const edge = await build({ ...full, framing: 'edge_cut' }, { aspectRatios: ['1:1'] });
    const whole = await build(full, { aspectRatios: ['1:1'] });
    expect(edge.image.equals(whole.image)).toBe(true);
  });

  it('a razão é a mais estreita da lista que deixa 20 % de folga, e sem lista é a exata, 1,5 vez a proporção, sem rótulo', async () => {
    expect((await build(bust(1.5))).aspectRatio).toBe('21:9');
    expect((await build(bust(0.8))).aspectRatio).toBe('4:3');
    expect((await build(bust(0.45))).aspectRatio).toBe('3:4');
    const free = await build(bust(0.9), { aspectRatios: null });
    expect(free.aspectRatio).toBeNull();
    expect(free.width / free.height).toBeCloseTo(1.35, 1);
  });

  it('figura mais larga que a imagem encolhe junto, sem passar das bordas', async () => {
    const result = await build(bust(0.45), { aspectRatios: ['9:21'] });
    const box = result.figureBox;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(result.width);
    expect(box.y + box.height).toBe(result.height);
    expect(box.height).toBeLessThan(80);
  });

  it('figura com cores perto do verde: a cor-chave é #0047BB', async () => {
    const green = await makeFacingFigure({ head: '#d9a066', body: '#00b140' });
    const result = await build(bust(0.9), { figure: green });
    expect(result.keyColor).toBe('#0047BB');
    expect(await facingPixel(result.image, 2, 2)).toEqual(KEY_BLUE);
  });

  it('figura que não deixa verde nem azul seguros: recusa, sem improvisar uma cor', async () => {
    const both = await makeFacingFigure({ head: '#00b140', body: '#0047bb' });
    await expect(build(bust(0.9), { figure: both })).rejects.toMatchObject({
      code: 'SPOT_CHARACTER_CUTOUT_FAILED',
      details: { reason: 'CUTOUT_KEY_UNSAFE' },
    });
  });

  it('recorte que falhou (sem a figura): lança SPOT_CHARACTER_CUTOUT_FAILED', async () => {
    await expect(build(bust(0.9), { figure: null })).rejects.toMatchObject({
      code: 'SPOT_CHARACTER_CUTOUT_FAILED',
      message: 'Não foi possível recortar o personagem para compor sobre a arte.',
    });
  });

  it('sem o parâmetro, o resultado não traz a caixa da figura nem a cor-chave', async () => {
    const result = await build(undefined);
    expect(result).not.toHaveProperty('figureBox');
    expect(result).not.toHaveProperty('keyColor');
  });
});
