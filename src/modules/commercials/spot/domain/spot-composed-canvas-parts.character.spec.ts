import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor, SpotComposeRect } from './spot-compose-descriptor';
import { buildSpotCanvasProps } from './spot-canvas-props';
import { composedCanvasParts } from './spot-composed-canvas-parts';
import { composedEnginePlacement } from './spot-composed-engine-placement';
import { composedEngineWindow } from './spot-composed-engine-window';
import { composedMockInputOf } from './spot-composed-mock-input';
import { composedSpotDocument } from './spot-composed-document.testutil';
import type { SpotDocument } from './spot-document';
import { rectAspectOf } from './spot-rect-aspect';
import { HEDRA_ASPECT_RATIOS } from './spot-hedra-aspect-ratios.testutil';

/**
 * O personagem do vídeo no retângulo da peça (62, task 1.22, D-34): `clip.box` é a caixa inteira da imagem do motor levada
 * à peça, de modo que a figura em repouso, desenhada com `contain` na base e no centro dela, caia sobre o retângulo.
 */
const LISTS: Array<[string, string[] | null]> = [
  ['a lista da Hedra', HEDRA_ASPECT_RATIOS],
  ['uma razão só (16:9)', ['16:9']],
  ['motor sem lista', null],
];
const urls = { art: 'http://x/a.png', clip: 'http://x/c.webm', audio: 'http://x/a.mp3' };

type Format = '4:5' | '9:16';
const SIZE: Record<Format, { width: number; height: number }> = {
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
};

/** O spot composto no formato `format`, com o retângulo do personagem em `rect`. */
function documentWith(format: Format, rect: SpotComposeRect): SpotDocument {
  const descriptor: SpotComposeDescriptor = composeDescriptorFixture();
  descriptor.format = format;
  composeBlock(descriptor, 'character').rect = rect;
  return composedSpotDocument(descriptor);
}

const boxOf = (document: SpotDocument, format: Format, ratios: string[] | null): PxRect => {
  const parts = composedCanvasParts(document, {}, SIZE[format], ratios);
  if (!parts?.clip) throw new Error('sem o personagem nas props');
  return parts.clip.box;
};

/** A figura em repouso na peça: a caixa da janela (a fração da altura e da largura que ela ocupa) dentro de `clip.box`. */
function restOnPiece(box: PxRect, window: { figureHeight: number; figureWidth: number }): PxRect {
  const w = box.w * window.figureWidth;
  const h = box.h * window.figureHeight;
  return { x: box.x + (box.w - w) / 2, y: box.y + box.h - h, w, h };
}

/** A proporção do retângulo na peça, como o documento a calcula (`composedCharacterOf`). */
const aspectOf = (format: Format, rect: SpotComposeRect) =>
  rectAspectOf(rect, { widthPx: SIZE[format].width, heightPx: SIZE[format].height });

/** A figura real posta pela imagem do motor e desenhada com `contain` na base e no centro de `clip.box` (o `SpotCanvas`). */
function drawnFigure(box: PxRect, placed: ReturnType<typeof composedEnginePlacement>): PxRect {
  const { canvas } = placed;
  const scale = Math.min(box.w / canvas.width, box.h / canvas.height);
  const left = box.x + (box.w - canvas.width * scale) / 2;
  const top = box.y + box.h - canvas.height * scale;
  return {
    x: left + placed.box.left * scale,
    y: top + placed.box.top * scale,
    w: placed.box.width * scale,
    h: placed.box.height * scale,
  };
}

const pxOf = (rect: SpotComposeRect, size: { width: number; height: number }): PxRect => ({
  x: rect.x * size.width,
  y: rect.y * size.height,
  w: rect.w * size.width,
  h: rect.h * size.height,
});

function expectWithin(actual: PxRect, expected: PxRect, tolerance: number) {
  for (const key of ['x', 'y', 'w', 'h'] as const) {
    expect(Math.abs(actual[key] - expected[key])).toBeLessThanOrEqual(tolerance);
  }
}

const BUST_3_8: SpotComposeRect = { x: 0.455, y: 0.012762819, w: 0.49, h: 0.347237181 };
const FULL_3_9: SpotComposeRect = { x: 0.08263856, y: 0.816, w: 0.111722881, h: 0.18 };

describe('composedCanvasParts: a caixa do personagem no vídeo, a imagem do motor levada à peça (62, 1.22)', () => {
  it('Conta da caixa: altura = a do retângulo / fração da figura, largura = altura × razão, centro e base do retângulo', () => {
    const document = documentWith('9:16', { x: 0.3, y: 0.4, w: 0.4, h: 0.3 });
    const { width, height } = SIZE['9:16'];
    // proporção (0,4 × 1080) / (0,3 × 1920) = 0,75: a razão pedida é 1,125 e a lista dá 4:3, com a figura a 90 % da altura
    const box = boxOf(document, '9:16', HEDRA_ASPECT_RATIOS);

    expect(Math.abs(box.h - (0.3 * height) / 0.9)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.w - box.h * (4 / 3))).toBeLessThanOrEqual(1);
    expect(Math.abs(box.x + box.w / 2 - 0.5 * width)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.h - 0.7 * height)).toBeLessThanOrEqual(1);
  });

  it('Busto da variação C no retângulo: 4:5, 16:9 e a figura a 90 %: clip.box x 293, y −35, w 926, h 521, e a figura cai no retângulo', () => {
    const document = documentWith('4:5', BUST_3_8);
    const box = boxOf(document, '4:5', HEDRA_ASPECT_RATIOS);

    expectWithin(box, { x: 293, y: -35, w: 926, h: 521 }, 1);
    expectWithin(
      restOnPiece(box, composedEngineWindow(aspectOf('4:5', BUST_3_8), HEDRA_ASPECT_RATIOS)),
      { x: 491, y: 17, w: 529, h: 469 },
      1,
    );
  });

  it('Inteiro da variação B no tamanho da peça: 9:16, 9:16 e a figura a 90 %: clip.box x 42, y 1528, w 216, h 384, a figura com 346 px de altura', () => {
    const document = documentWith('9:16', FULL_3_9);
    const box = boxOf(document, '9:16', HEDRA_ASPECT_RATIOS);

    expectWithin(box, { x: 42, y: 1528, w: 216, h: 384 }, 1);
    expect(
      restOnPiece(box, composedEngineWindow(aspectOf('9:16', FULL_3_9), HEDRA_ASPECT_RATIOS)).h,
    ).toBeCloseTo(345.6, 0);
  });

  it.each<[string, Format, SpotComposeRect, { width: number; height: number }]>([
    ['busto da 3.8 (322 × 285 px)', '4:5', BUST_3_8, { width: 322, height: 285 }],
    ['inteiro da 3.9 (383 × 1097 px)', '9:16', FULL_3_9, { width: 383, height: 1097 }],
  ])(
    'a figura real do kit, posta pela imagem do motor e desenhada na caixa, cai no retângulo: %s (até 1 px do arredondamento)',
    (_name, format, rect, figure) => {
      const document = documentWith(format, rect);
      const window = composedEngineWindow(aspectOf(format, rect), HEDRA_ASPECT_RATIOS);
      const drawn = drawnFigure(
        boxOf(document, format, HEDRA_ASPECT_RATIOS),
        composedEnginePlacement(figure, window),
      );

      expectWithin(drawn, pxOf(rect, SIZE[format]), 1);
    },
  );

  it('Figura encolhida na caixa: proporção 2,5 em 21:9 com a figura a 56 % da altura, a altura da caixa é a do retângulo / 0,56', () => {
    // 0,5 × 1080 = 540 px por 0,16 × 1350 = 216 px: proporção 2,5, e nenhuma razão da Hedra dá a folga
    const rect: SpotComposeRect = { x: 0.2, y: 0.5, w: 0.5, h: 0.16 };
    const document = documentWith('4:5', rect);
    const box = boxOf(document, '4:5', HEDRA_ASPECT_RATIOS);
    const window = composedEngineWindow(aspectOf('4:5', rect), HEDRA_ASPECT_RATIOS);

    expect(window.label).toBe('21:9');
    expect(window.figureHeight).toBeCloseTo(0.56, 10);
    expect(Math.abs(box.h - (0.16 * 1350) / 0.56)).toBeLessThanOrEqual(0.5);
    expectWithin(restOnPiece(box, window), pxOf(rect, SIZE['4:5']), 1);
    // a figura real de 540 × 216 px (proporção 2,5), posta pela imagem do motor (o `ceil` e o `round` da imagem)
    const drawn = drawnFigure(box, composedEnginePlacement({ width: 540, height: 216 }, window));
    expectWithin(drawn, pxOf(rect, SIZE['4:5']), 0.02 * 216);
  });

  it('Mock com a mesma caixa: o clipe falso tem a razão da imagem do motor, e o contain dele em clip.box deixa no máximo 1 px de sobra', () => {
    for (const [format, rect] of [
      ['4:5', BUST_3_8],
      ['9:16', FULL_3_9],
    ] as const) {
      const document = documentWith(format, rect);
      const box = boxOf(document, format, HEDRA_ASPECT_RATIOS);
      const ratio = composedMockInputOf(document, { keyColor: '#00B140' }, HEDRA_ASPECT_RATIOS)
        ?.ratio as number;
      const drawnWidth = Math.min(box.w, box.h * ratio);

      expect(box.w - drawnWidth).toBeLessThanOrEqual(1);
      expect(box.h - drawnWidth / ratio).toBeLessThanOrEqual(1);
    }
  });

  it('Documento sem o descritor congelado: sem as partes do spot composto, como hoje', () => {
    const document = documentWith('9:16', FULL_3_9);
    if (document.art.kind === 'composed') delete (document.art as { composed?: unknown }).composed;

    expect(composedCanvasParts(document, {}, SIZE['9:16'], HEDRA_ASPECT_RATIOS)).toBeNull();
  });

  it('Modos atuais: sem alpha nem box, mesmo com a lista de razões nas entradas', () => {
    const document = documentWith('9:16', FULL_3_9);
    document.art.kind = 'upload';
    const props = buildSpotCanvasProps({
      document,
      compiled: { totalMs: 4000, highlights: [] },
      urls,
      engineAspectRatios: HEDRA_ASPECT_RATIOS,
    });

    expect(props.clip).not.toHaveProperty('alpha');
    expect(props.clip).not.toHaveProperty('box');
  });
});

describe('composedCanvasParts, varredura: a figura cai sobre o retângulo, nos dois formatos (L-25)', () => {
  const ASPECTS = Array.from({ length: 281 }, (_, i) => Math.round((0.2 + i * 0.01) * 100) / 100);
  /** As alturas da figura em px: o busto do B3 (285, a menor figura real), o meio corpo e o inteiro do kit. */
  const HEIGHTS = [285, 777, 2000];

  /** O retângulo de proporção `aspect` na peça: inteiro dentro dela, ou passando 5 % da altura da borda de baixo (`edge_cut`). */
  function rectOf(format: Format, aspect: number, overBottom: boolean): SpotComposeRect {
    const { width, height } = SIZE[format];
    const h = Math.min(0.3, (0.9 * width) / (aspect * height));
    const w = (aspect * h * height) / width;
    return { x: (1 - w) / 2, y: overBottom ? 1 + 0.05 * h - h : 0.4, w, h };
  }

  const KEYS = ['x', 'y', 'w', 'h'] as const;

  /** A conta exata da caixa: a janela dentro de `clip.box` cai no retângulo com até 1 px, sem a figura real (só a conta). */
  function boxMissesOf(format: Format, aspect: number, ratios: string[] | null): string[] {
    return [false, true].flatMap((overBottom) => {
      const rect = rectOf(format, aspect, overBottom);
      const box = boxOf(documentWith(format, rect), format, ratios);
      const rest = restOnPiece(box, composedEngineWindow(aspectOf(format, rect), ratios));
      const want = pxOf(rect, SIZE[format]);
      return KEYS.filter((key) => Math.abs(rest[key] - want[key]) > 1).map(
        (key) => `${key}, proporção ${aspect}, passando da borda de baixo: ${overBottom}`,
      );
    });
  }

  /**
   * A figura POSTA de verdade (`composedEnginePlacement`, com o `ceil` da altura e o `round` da largura) e desenhada na caixa
   * com `contain`: o desvio de cada lado contra o retângulo passa de `max(1 px, 2 % do lado)` (PV-44).
   */
  function placedMissesOf(
    at: { format: Format; aspect: number; height: number },
    ratios: string[] | null,
  ): string[] {
    const { format, aspect, height } = at;
    return [false, true].flatMap((overBottom) => {
      const rect = rectOf(format, aspect, overBottom);
      const figure = { width: Math.max(1, Math.round(aspect * height)), height };
      const window = composedEngineWindow(aspectOf(format, rect), ratios);
      const drawn = drawnFigure(
        boxOf(documentWith(format, rect), format, ratios),
        composedEnginePlacement(figure, window),
      );
      const want = pxOf(rect, SIZE[format]);
      return KEYS.filter((key) => {
        const side = key === 'x' || key === 'w' ? want.w : want.h;
        return Math.abs(drawn[key] - want[key]) > Math.max(1, 0.02 * side);
      }).map(
        (key) => `${key}, proporção ${aspect}, altura ${height}, borda de baixo: ${overBottom}`,
      );
    });
  }

  describe.each<Format>(['4:5', '9:16'])('formato %s', (format) => {
    it.each(LISTS)(
      '%s: a caixa leva a janela ao retângulo (±1 px), no formato todo e passando da borda de baixo',
      (_name, ratios) => {
        expect(ASPECTS.flatMap((aspect) => boxMissesOf(format, aspect, ratios))).toEqual([]);
      },
    );

    it.each(LISTS)(
      '%s: a figura posta pela imagem do motor cai no retângulo com até max(1 px, 2 % do lado), nas três alturas',
      (_name, ratios) => {
        const misses = ASPECTS.flatMap((aspect) =>
          HEIGHTS.flatMap((height) => placedMissesOf({ format, aspect, height }, ratios)),
        );

        expect(misses).toEqual([]);
      },
    );
  });
});
