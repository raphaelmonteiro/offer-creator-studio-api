import { composedEngineImage } from './spot-composed-engine-image';
import { engineCutoutOf } from './spot-composed-engine-cutout.testutil';
import type { SpotComposeFraming } from '../domain/spot-compose-descriptor';

/** As razões que a Hedra aceita (`spot-engines.ts`). */
const HEDRA = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'];

interface Size {
  width: number;
  height: number;
}

/** A imagem do motor de uma figura de `figure` px (a parte de cima de um corpo de `whole`, no busto e no meio corpo). */
async function imageOf(args: {
  framing: SpotComposeFraming;
  figure: Size;
  whole?: Size;
  targetAspect: number;
  aspectRatios?: string[] | null;
}) {
  const cut = args.framing === 'bust' || args.framing === 'half_body';
  const whole = args.whole ?? args.figure;
  const { cutout, cutRatio } = await engineCutoutOf({
    whole,
    ...(cut ? { bust: args.figure } : {}),
  });
  return composedEngineImage({
    cutout,
    character: {
      framing: args.framing,
      cutRatio: cut ? cutRatio : null,
      targetAspect: args.targetAspect,
    },
    aspectRatios: args.aspectRatios === undefined ? HEDRA : args.aspectRatios,
  });
}

/** O que a figura deixa na imagem, em fração da imagem: a largura dela, a altura e a folga de cada lado e de cima. */
function shareOf(result: Awaited<ReturnType<typeof imageOf>>) {
  const { figureBox, width, height } = result;
  return {
    figureWidth: figureBox.width / width,
    figureHeight: figureBox.height / height,
    left: figureBox.x / width,
    right: (width - figureBox.x - figureBox.width) / width,
    top: figureBox.y / height,
  };
}

describe('composedEngineImage: a janela do motor do personagem composto (62, 1.22; D-32 e D-33, B3)', () => {
  it('Busto vai em 1:1: proporção 0,6, a figura a 90 % da altura e a 54 % da largura, com 23 % de folga de cada lado', async () => {
    const result = await imageOf({
      framing: 'bust',
      figure: { width: 270, height: 450 },
      whole: { width: 300, height: 1000 },
      targetAspect: 0.6,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('1:1');
    expect([result.width, result.height]).toEqual([500, 500]);
    expect(share.figureHeight).toBeCloseTo(0.9, 2);
    expect(share.figureWidth).toBeCloseTo(0.54, 2);
    expect(share.left).toBeCloseTo(0.23, 2);
    expect(share.right).toBeCloseTo(0.23, 2);
    expect(result.figureBox.y + result.figureBox.height).toBe(result.height);
  });

  it('Busto do Fazendeiro vai em 16:9: proporção 0,9, a 45,6 % da largura e 27,2 % de folga de cada lado', async () => {
    const result = await imageOf({
      framing: 'bust',
      figure: { width: 405, height: 450 },
      whole: { width: 405, height: 1000 },
      targetAspect: 0.9,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('16:9');
    expect(share.figureWidth).toBeCloseTo(0.456, 2);
    expect(share.left).toBeCloseTo(0.272, 2);
    expect(share.right).toBeCloseTo(0.272, 2);
  });

  it('Busto de ombros largos ganha folga: 322 × 285 px, retângulo 1,129, é 16:9 de 564 × 317 e a figura a 90 % da altura e a 57,2 % da largura (a regra anterior: 1:1 e 100 %)', async () => {
    const result = await imageOf({
      framing: 'bust',
      figure: { width: 322, height: 285 },
      whole: { width: 383, height: 1097 },
      targetAspect: 1.1292,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('16:9');
    expect([result.width, result.height]).toEqual([564, 317]);
    expect(result.figureBox.width).toBe(322);
    expect(share.figureHeight).toBeCloseTo(0.9, 2);
    expect(share.figureWidth).toBeCloseTo(0.572, 2);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.214 - 1 / 564);
  });

  it('Meio corpo ganha folga: 375 × 461 px, proporção 0,813, é 4:3 e a figura a 54,9 % da largura, com 22,5 % de folga (a regra anterior: 3:4 e 97,7 %)', async () => {
    const result = await imageOf({
      framing: 'half_body',
      figure: { width: 375, height: 461 },
      whole: { width: 383, height: 1097 },
      targetAspect: 0.813,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('4:3');
    expect([result.width, result.height]).toEqual([684, 513]);
    expect(share.figureWidth).toBeCloseTo(0.549, 2);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.225 - 1 / 684);
  });

  it('Figura inteira ganha folga: 383 × 1097 px, proporção 0,349, é 9:16 de 686 × 1219 e a figura a 55,8 % da largura, com 22,1 % de folga (a regra anterior: 9:21 e 13,3 %)', async () => {
    const result = await imageOf({
      framing: 'full',
      figure: { width: 383, height: 1097 },
      targetAspect: 0.349,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('9:16');
    expect([result.width, result.height]).toEqual([686, 1219]);
    expect(share.figureWidth).toBeCloseTo(0.558, 2);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.221 - 1 / 686);
  });

  it('Figura muito estreita: 250 × 1000 px, proporção 0,25, é 9:21 (a mais estreita da lista) e a figura a 52,5 % da largura, com 23,8 % de folga', async () => {
    const result = await imageOf({
      framing: 'full',
      figure: { width: 250, height: 1000 },
      targetAspect: 0.25,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('9:21');
    expect(share.figureWidth).toBeCloseTo(0.525, 2);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.238 - 1 / result.width);
  });

  it('Nenhuma razão dá a folga: 500 × 200 px, proporção 2,5, é 21:9 de 835 × 358 e a figura encolhe até 60 % da largura, a 56 % da altura, na borda de baixo', async () => {
    const result = await imageOf({
      framing: 'full',
      figure: { width: 500, height: 200 },
      targetAspect: 2.5,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('21:9');
    expect([result.width, result.height]).toEqual([835, 358]);
    expect(share.figureWidth).toBeCloseTo(0.6, 2);
    expect(share.figureHeight).toBeCloseTo(0.56, 2);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.2 - 1 / 835);
    expect(result.figureBox.y + result.figureBox.height).toBe(result.height);
  });

  it('Motor sem lista de razões: o busto do B3 sem `aspectRatios` tem razão 1,693 sem rótulo, a figura a 90 % da altura e a 60 % da largura', async () => {
    const result = await imageOf({
      framing: 'bust',
      figure: { width: 322, height: 285 },
      whole: { width: 383, height: 1097 },
      targetAspect: 1.1292,
      aspectRatios: null,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBeNull();
    expect(result.width / result.height).toBeCloseTo(1.693, 2);
    expect(share.figureHeight).toBeCloseTo(0.9, 2);
    expect(share.figureWidth).toBeCloseTo(0.6, 2);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.2 - 1 / result.width);
  });

  it('Figura mais larga que o retângulo: 330 × 285 px (1,158) no retângulo de 1,129 é 16:9 como o dele, e a figura encolhe para a caixa de 57,2 % sem passar da folga de 21,4 %', async () => {
    const result = await imageOf({
      framing: 'bust',
      figure: { width: 330, height: 285 },
      whole: { width: 383, height: 1097 },
      targetAspect: 1.1292,
    });
    const share = shareOf(result);

    expect(result.aspectRatio).toBe('16:9');
    expect(result.figureBox.width).toBeLessThan(330);
    expect(result.figureBox.width / result.figureBox.height).toBeCloseTo(330 / 285, 1);
    expect(share.figureWidth).toBeLessThanOrEqual(0.572 + 1 / 564);
    expect(Math.min(share.left, share.right)).toBeGreaterThanOrEqual(0.214 - 1 / 564);
  });

  it.each<SpotComposeFraming>(['full', 'edge_cut'])(
    'Inteiro na base (%s): a figura de pé, centrada, com a base na borda de baixo, a 90 % da altura, na razão que a regra escolhe',
    async (framing) => {
      const result = await imageOf({
        framing,
        figure: { width: 383, height: 1097 },
        targetAspect: 0.349,
      });

      expect(result.figureBox.y + result.figureBox.height).toBe(result.height);
      expect(
        Math.abs(result.figureBox.x * 2 + result.figureBox.width - result.width),
      ).toBeLessThanOrEqual(1);
      expect(result.figureBox.height / result.height).toBeCloseTo(0.9, 2);
    },
  );

  it('Figura mais estreita que o retângulo: a figura fica no tamanho dela, nunca cresce', async () => {
    const result = await imageOf({
      framing: 'full',
      figure: { width: 200, height: 1000 },
      targetAspect: 0.349,
    });

    expect(result.figureBox.width).toBe(200);
    expect(result.figureBox.height).toBe(1000);
  });
});
