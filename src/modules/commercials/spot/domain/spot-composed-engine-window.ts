import { ratioOfLabel } from './spot-model-facing';

/** A figura ocupa esta fração da altura da imagem que o motor recebe (a mesma do `composite` de hoje). */
export const SPOT_ENGINE_FIGURE_HEIGHT = 0.9;

/**
 * Folga lateral mínima da figura na imagem do motor: fração da largura, de cada lado (change 62, D-32, B3). A caixa do
 * movimento do motor passa da figura em repouso, e a conferência de enquadramento recusa a tomada que encosta a 2 % da
 * borda; os 20 % cobrem os 11,5 pontos medidos mais essa margem, com sobra para os gestos que não foram medidos.
 */
export const SPOT_ENGINE_SIDE_GAP = 0.2;

/** A maior fração da largura que a figura ocupa: o que sobra depois das duas folgas laterais. */
const MAX_FIGURE_WIDTH = 1 - 2 * SPOT_ENGINE_SIDE_GAP;

/** Ruído de ponto flutuante na comparação de razões (a razão pedida é um produto; as da lista, quocientes). */
const EPSILON = 1e-9;

/** A imagem que o motor recebe no modo "Compor a peça": a razão e o espaço que a figura ocupa nela. */
export interface ComposedEngineWindow {
  /** O rótulo que vai ao motor (`16:9`); `null` quando o motor não tem lista de razões. */
  label: string | null;
  /** Largura / altura da imagem. */
  ratio: number;
  /** A fração da altura da imagem que a figura ocupa (0,9, ou menos quando nenhuma razão dá a folga). */
  figureHeight: number;
  /** A fração da largura da imagem que a figura ocupa (no máximo 0,6). */
  figureWidth: number;
}

/** Entre as razões da lista, a mais estreita que serve; sem nenhuma que sirva, a mais larga. Empate: a primeira da lista. */
function narrowestFitting(wanted: number, labels: string[]): { label: string; ratio: number } {
  let fitting: { label: string; ratio: number } | null = null;
  let widest = { label: labels[0], ratio: ratioOfLabel(labels[0]) };
  for (const label of labels) {
    const ratio = ratioOfLabel(label);
    if (ratio >= wanted - EPSILON && (!fitting || ratio < fitting.ratio))
      fitting = { label, ratio };
    if (ratio > widest.ratio) widest = { label, ratio };
  }
  return fitting ?? widest;
}

/**
 * A janela do motor do personagem composto (change 62, task 1.22, D-32 e D-33): a partir da proporção do retângulo do
 * personagem na peça (`targetAspect`, largura / altura) e das razões que o motor aceita. A razão pedida é a em que a figura,
 * a 90 % da altura, ocupa 60 % da largura (1,5 vez a proporção); a imagem tem a MAIS ESTREITA da lista que não fica abaixo
 * dela, e a figura fica a 90 % da altura com a folga lateral de 20 % ou mais. Se nenhuma razão da lista chega lá, a imagem
 * tem a mais larga, e a figura encolhe até os 20 % de folga (fração da altura `0,6 × razão / proporção`). Motor sem lista:
 * a razão pedida, exata e sem rótulo. A volta usa a mesma conta (`composedCanvasParts`). Pura.
 */
export function composedEngineWindow(
  targetAspect: number,
  aspectRatios: string[] | null,
): ComposedEngineWindow {
  const wanted = (SPOT_ENGINE_FIGURE_HEIGHT * targetAspect) / MAX_FIGURE_WIDTH;
  const chosen =
    aspectRatios && aspectRatios.length > 0 ? narrowestFitting(wanted, aspectRatios) : null;
  const ratio = chosen?.ratio ?? wanted;
  const figureHeight = Math.min(
    SPOT_ENGINE_FIGURE_HEIGHT,
    (MAX_FIGURE_WIDTH * ratio) / targetAspect,
  );
  return {
    label: chosen?.label ?? null,
    ratio,
    figureHeight,
    figureWidth: (figureHeight * targetAspect) / ratio,
  };
}
