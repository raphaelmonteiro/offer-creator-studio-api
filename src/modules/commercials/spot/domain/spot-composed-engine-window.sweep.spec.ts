import { composedOpenEdges } from './spot-clip-composed';
import type { SpotComposeFraming } from './spot-compose-descriptor';
import { composedEnginePlacement } from './spot-composed-engine-placement';
import { composedEngineWindow, SPOT_ENGINE_SIDE_GAP } from './spot-composed-engine-window';
import { judgeFraming } from './spot-framing';
import type { FractionBoxLike } from './spot-framing';
import { HEDRA_ASPECT_RATIOS } from './spot-hedra-aspect-ratios.testutil';

/**
 * A varredura da regra da janela do motor (62, task 1.22, L-25), SEM passar pelo clipe falso (que não sabe onde está a figura:
 * `design.md`, "B3"): para cada enquadramento, lista de razões, proporção e altura da figura, a caixa em repouso que sai do
 * posicionamento tem a folga da regra, e essa caixa alargada pela amplitude suposta do motor passa em `judgeFraming`.
 */
const FRAMINGS: SpotComposeFraming[] = ['full', 'edge_cut', 'half_body', 'bust'];
const LISTS: Array<[string, string[] | null]> = [
  ['a lista da Hedra', HEDRA_ASPECT_RATIOS],
  ['uma razão só (16:9)', ['16:9']],
  ['motor sem lista', null],
];
const HEIGHTS = [50, 111, 285, 777, 2000];
/** A proporção real da figura contra a do retângulo: mais estreita, igual e 5 % mais larga. */
const FIGURE_SKEWS = [0.9, 1, 1.05];
const TABLE = [1.129, 1.344, 0.813, 0.9, 0.6, 0.349, 0.25, 2.5];
const ASPECTS = [
  ...Array.from({ length: 281 }, (_, i) => Math.round((0.2 + i * 0.01) * 100) / 100),
  ...TABLE,
];

/** A amplitude suposta do movimento do motor (`design.md`, "Amplitude"): 12 % da largura de cada lado e 5 % da altura. */
const SIDE_REACH = 0.12;
const UP_REACH = 0.05;

interface Rest {
  canvas: { width: number; height: number };
  box: { left: number; top: number; width: number; height: number };
}

function restOf(aspect: number, ratios: string[] | null, height: number, skew: number): Rest {
  const figure = { width: Math.max(1, Math.round(aspect * height * skew)), height };
  return composedEnginePlacement(figure, composedEngineWindow(aspect, ratios));
}

/** O que a conferência do clipe diz da caixa em repouso alargada (`side` da largura de cada lado, 5 % para cima). */
function judgeWidened(rest: Rest, framing: SpotComposeFraming, side: number) {
  const { canvas, box } = rest;
  const cut = framing === 'half_body' || framing === 'bust';
  const top = box.top - UP_REACH * canvas.height;
  const bottom = cut ? canvas.height : box.top + box.height - UP_REACH * canvas.height;
  const left = box.left - side * canvas.width;
  const bbox: FractionBoxLike = {
    x: left / canvas.width,
    y: top / canvas.height,
    w: (box.width + 2 * side * canvas.width) / canvas.width,
    h: (bottom - top) / canvas.height,
  };
  return judgeFraming({
    bbox,
    edgesOnFrame: { left: false, right: false, top: false, bottom: false },
    score: 1,
    lowScore: false,
    openEdges: composedOpenEdges({ framing }),
  });
}

/** O que a regra não cumpre num caso: a folga lateral (20 %) e a de cima (10 %), menos 1 px, e a conferência da caixa alargada. */
function problemsOf(
  at: { aspect: number; height: number; skew: number },
  ratios: string[] | null,
  framing: SpotComposeFraming,
): string[] {
  const rest = restOf(at.aspect, ratios, at.height, at.skew);
  const { canvas, box } = rest;
  const side = Math.min(box.left, canvas.width - box.left - box.width);
  const where = `proporção ${at.aspect}, altura ${at.height}, desvio ${at.skew}`;
  const judged = judgeWidened(rest, framing, SIDE_REACH);
  return [
    ...(side < SPOT_ENGINE_SIDE_GAP * canvas.width - 1 ? [`lateral: ${where}`] : []),
    ...(box.top < 0.1 * canvas.height - 1 ? [`topo: ${where}`] : []),
    ...(judged.ok ? [] : [`${judged.reason} ${judged.edges}: ${where}`]),
  ];
}

describe('a janela do motor, varredura (62, 1.22): folga e conferência de enquadramento', () => {
  describe.each(FRAMINGS)('enquadramento %s', (framing) => {
    it.each(LISTS)(
      '%s: folga lateral de 20 %% e de cima de 10 %% (menos 1 px) e a caixa alargada passa em judgeFraming',
      (_name, ratios) => {
        const problems = ASPECTS.flatMap((aspect) =>
          HEIGHTS.flatMap((height) =>
            FIGURE_SKEWS.flatMap((skew) => problemsOf({ aspect, height, skew }, ratios, framing)),
          ),
        );

        expect(problems).toEqual([]);
      },
    );
  });

  it.each<[string, number, string[] | null]>([
    [
      'figura encolhida (nenhuma razão da Hedra dá a folga), proporção 2,5',
      2.5,
      HEDRA_ASPECT_RATIOS,
    ],
    ['figura encolhida, proporção 3', 3, HEDRA_ASPECT_RATIOS],
    ['motor sem lista, proporção 1,129', 1.129, null],
    ['motor sem lista, proporção 0,35', 0.35, null],
  ])(
    'a borda da regra, %s: 20 %% de folga exatos; alargada 17,9 %% passa e alargada 18,1 %% reprova',
    (_name, aspect, ratios) => {
      const rest = restOf(aspect, ratios, 2000, 1);
      const side = Math.min(rest.box.left, rest.canvas.width - rest.box.left - rest.box.width);

      expect(side / rest.canvas.width).toBeCloseTo(SPOT_ENGINE_SIDE_GAP, 3);
      for (const framing of FRAMINGS) {
        expect(judgeWidened(rest, framing, 0.179).ok).toBe(true);
        expect(judgeWidened(rest, framing, 0.181)).toMatchObject({
          ok: false,
          reason: 'CROPPED_EDGE',
          edges: ['left', 'right'],
        });
      }
    },
  );

  it('a regra anterior (a razão aceita mais próxima, a figura encolhida só para caber) reprova o busto do B3: o teste tem dentes', () => {
    // A janela de `444890a` para o busto da 3.8: 1:1, a figura de 322 × 285 encolhida para a largura da imagem de 317 px.
    const rest: Rest = {
      canvas: { width: 317, height: 317 },
      box: { left: 0, top: 32, width: 317, height: 285 },
    };

    expect(judgeWidened(rest, 'bust', SIDE_REACH)).toMatchObject({
      ok: false,
      reason: 'CROPPED_EDGE',
      edges: ['left', 'right'],
    });
  });
});
