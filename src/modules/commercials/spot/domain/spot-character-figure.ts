import { MC_BODY_TILE_MIN_FACE_FRACTION } from '../../domain/mc-body-tile';
import type { AlphaMask } from './spot-character-mask';
import type { SpotComposeRect } from './spot-compose-descriptor';

/**
 * Geometria da figura recortada do personagem (change 61, D-2, D-3, D-7), pura sobre o alfa: faixas da silhueta,
 * pescoço, caixa do rosto e as linhas padrão do busto e do meio corpo. A tela usa as mesmas frações que o servidor.
 */

/** Alfa acima disto é figura (o mesmo limite de `figureBounds`, do recorte). */
export const SPOT_CHARACTER_OPAQUE_ALPHA = 16;
/** Quantas faixas de altura a prévia entrega (cada uma cobre 1 % da altura da figura). */
export const SPOT_CHARACTER_BANDS = 100;
/** Faixa da altura em que se procura o pescoço (fração da altura da figura). */
export const SPOT_CHARACTER_NECK_WINDOW = { from: 0.12, to: 0.55 } as const;
/** O pescoço só vale se a linha mais estreita tiver até esta fração da largura mediana da faixa. */
const NECK_NARROWNESS = 0.85;
/** A linha do corte fica pelo menos isto (fração da altura) abaixo do pescoço. */
export const SPOT_CHARACTER_CUT_BELOW_NECK = 0.03;
/** Linha mais baixa que o corte aceita (fração da altura da figura). */
export const SPOT_CHARACTER_CUT_MAX = 0.95;
const BUST = { neckTimes: 2, max: 0.6 } as const;
const HALF_BODY = { neckTimes: 3.2, max: 0.85 } as const;

/** Esquerda e direita (esta exclusiva) da silhueta de uma linha, em pixels da figura. */
export type RowSpan = [left: number, right: number];
/** Esquerda e direita de uma faixa, em frações da largura da figura; `null` na faixa sem pixel. */
export type FigureBand = [left: number, right: number] | null;

export interface SpotCharacterFigure {
  width: number;
  height: number;
  /** Altura do pescoço, fração da altura da figura. */
  neckRatio: number;
  /** Do alto da figura ao pescoço, com a largura da silhueta nessas linhas (frações da figura). */
  face: SpotComposeRect;
  defaults: { bust: number; halfBody: number };
  cutRange: { min: number; max: number };
  bands: FigureBand[];
}

const round = (value: number, digits: number): number => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

/** A silhueta de cada linha da figura (`null` na linha sem pixel opaco). */
export function rowSpansOf(mask: AlphaMask): Array<RowSpan | null> {
  const spans: Array<RowSpan | null> = [];
  for (let y = 0; y < mask.height; y += 1) {
    const row = y * mask.width;
    let left = -1;
    let right = -1;
    for (let x = 0; x < mask.width; x += 1) {
      if (mask.data[row + x] <= SPOT_CHARACTER_OPAQUE_ALPHA) continue;
      if (left < 0) left = x;
      right = x;
    }
    spans.push(left < 0 ? null : [left, right + 1]);
  }
  return spans;
}

function unionOf(spans: ReadonlyArray<RowSpan | null>): RowSpan | null {
  let union: RowSpan | null = null;
  for (const span of spans) {
    if (span) union = union ? [Math.min(union[0], span[0]), Math.max(union[1], span[1])] : span;
  }
  return union;
}

/** As 100 faixas da silhueta: a faixa `i` cobre as linhas de `i %` a `(i + 1) %` da altura (ao menos uma linha). */
export function bandsOf(spans: ReadonlyArray<RowSpan | null>, width: number): FigureBand[] {
  const height = spans.length;
  return Array.from({ length: SPOT_CHARACTER_BANDS }, (_, band) => {
    const from = Math.min(height - 1, Math.floor((band * height) / SPOT_CHARACTER_BANDS));
    const to = Math.max(from + 1, Math.floor(((band + 1) * height) / SPOT_CHARACTER_BANDS));
    const union = unionOf(spans.slice(from, to));
    return union ? [round(union[0] / width, 4), round(union[1] / width, 4)] : null;
  });
}

/** A largura da silhueta numa linha (`null` na linha sem pixel opaco). */
type WidthAt = (y: number) => number | null;

/** Linhas seguidas de uma mesma largura: da `first` à `last`, ambas incluídas. */
interface Run {
  first: number;
  last: number;
  width: number;
}

/** Linha de 85 % da altura: o limite de baixo da procura da junção da cabeça grande com o corpo (D-21). */
const HEAD_JUNCTION_BOTTOM = 0.85;

/** A linha do meio da sequência. */
const middleOf = (run: Run): number => run.first + Math.floor((run.last - run.first) / 2);

/** A largura mediana das linhas com pixel entre `from` e `to`; `null` sem nenhuma. */
function medianWidth(widthAt: WidthAt, from: number, to: number): number | null {
  const widths: number[] = [];
  for (let y = from; y <= to; y += 1) widthAt(y) !== null && widths.push(widthAt(y));
  widths.sort((a, b) => a - b);
  return widths.length === 0 ? null : widths[Math.floor(widths.length / 2)];
}

/** A primeira sequência de linhas da menor largura entre `from` e `to`; `null` sem nenhuma linha com pixel. */
function narrowestRun(widthAt: WidthAt, from: number, to: number): Run | null {
  let first = -1;
  for (let y = from; y <= to; y += 1) {
    if (widthAt(y) !== null && (first < 0 || widthAt(y) < widthAt(first))) first = y;
  }
  if (first < 0) return null;
  let last = first;
  while (last < to && widthAt(last + 1) === widthAt(first)) last += 1;
  return { first, last, width: widthAt(first) };
}

/** Alguma linha acima de `from` é mais larga que `width` (a cabeça pequena que fica acima da faixa). */
function widerRowAbove(widthAt: WidthAt, from: number, width: number): boolean {
  for (let y = 0; y < from; y += 1) if (widthAt(y) > width) return true;
  return false;
}

/** A última linha da maior largura entre 0 e `to`: onde a cabeça é mais larga (no empate, a mais baixa). */
function widestRowUpTo(widthAt: WidthAt, to: number): number {
  let widest = 0;
  for (let y = 1; y <= to; y += 1)
    if (widthAt(y) !== null && widthAt(y) >= (widthAt(widest) ?? 0)) widest = y;
  return widest;
}

/**
 * A cabeça passa da faixa (D-21): a silhueta alarga até a linha mais larga e estreita depois dela, e o pescoço é a
 * junção da cabeça com o corpo, o meio da sequência mais estreita entre a linha mais larga e a de 85 % da altura (sem
 * encostar em nenhuma das duas e com até 85 % da largura da mais larga). Sem junção, o pescoço é o fim da faixa. Se a
 * linha mais larga é a do fim da faixa (a silhueta só alarga), não há pescoço, mesmo com uma cintura mais abaixo.
 */
function bigHeadNeckRow(widthAt: WidthAt, to: number, height: number): number | null {
  const widest = widestRowUpTo(widthAt, to);
  if (widest === to) return null;
  const bottom = Math.floor(height * HEAD_JUNCTION_BOTTOM);
  const run = narrowestRun(widthAt, widest, bottom);
  const joins = run && run.first > widest && run.last < bottom;
  return joins && run.width <= NECK_NARROWNESS * widthAt(widest) ? middleOf(run) : to;
}

/**
 * O pescoço (D-2, D-21): a linha do meio da sequência mais estreita da silhueta entre 12 % e 55 % da altura. `null`
 * quando não há pescoço visível: a mais estreita tem mais de 85 % da largura mediana da faixa, ou a silhueta só
 * alarga até 55 %. Quando a sequência encosta numa ponta da faixa (a cabeça é maior que ela), vale a regra da
 * cabeça grande, `bigHeadNeckRow`, exceto no começo da faixa com uma cabeça mais larga acima, que é um pescoço
 * curto de verdade.
 */
export function neckRowOf(spans: ReadonlyArray<RowSpan | null>): number | null {
  const from = Math.ceil(spans.length * SPOT_CHARACTER_NECK_WINDOW.from);
  const to = Math.floor(spans.length * SPOT_CHARACTER_NECK_WINDOW.to);
  const widthAt: WidthAt = (y) => (spans[y] ? spans[y][1] - spans[y][0] : null);
  const run = narrowestRun(widthAt, from, to);
  if (!run || run.width > NECK_NARROWNESS * medianWidth(widthAt, from, to)) return null;
  if (run.first > from && run.last < to) return middleOf(run);
  if (run.first === from && widerRowAbove(widthAt, from, run.width)) return middleOf(run);
  return bigHeadNeckRow(widthAt, to, spans.length);
}

/** A caixa do rosto: do alto da figura até a linha do pescoço, com a largura da silhueta nessas linhas. */
function faceOf(
  spans: ReadonlyArray<RowSpan | null>,
  width: number,
  neckRatio: number,
  neckRow: number,
): SpotComposeRect {
  const union = unionOf(spans.slice(0, Math.max(1, neckRow)));
  const [left, right] = union ?? [0, width];
  return { x: round(left / width, 4), y: 0, w: round((right - left) / width, 4), h: neckRatio };
}

/** A linha mais alta que o corte aceita (D-3): logo abaixo do queixo, `pescoço + 0,03`. */
export function cutMinRatioOf(neckRatio: number): number {
  return round(neckRatio + SPOT_CHARACTER_CUT_BELOW_NECK, 4);
}

/** Arredonda para cima em 2 casas, sem o erro de ponto flutuante (0,72 × 100 pode dar 72,00000000000001). */
const ceilTo2 = (value: number): number => Math.ceil(value * 100 - 1e-9) / 100;

/**
 * Linhas padrão do busto e do meio corpo, pelo pescoço (D-2, D-21): `min(2 × pescoço; 0,6)` e `min(3,2 × pescoço; 0,85)`,
 * nunca acima de `pescoço + 0,03` (a faixa da linha, `cutMinRatioOf`): quando a conta dá menos, vale esse piso
 * arredondado para cima em 2 casas, para a linha padrão nunca nascer num valor que o servidor recusa.
 */
export function defaultCutRatios(neckRatio: number): SpotCharacterFigure['defaults'] {
  const floor = ceilTo2(cutMinRatioOf(neckRatio));
  return {
    bust: Math.max(round(Math.min(BUST.neckTimes * neckRatio, BUST.max), 2), floor),
    halfBody: Math.max(round(Math.min(HALF_BODY.neckTimes * neckRatio, HALF_BODY.max), 2), floor),
  };
}

/** Pescoço, rosto, linhas padrão, faixa da linha e faixas da silhueta de uma figura recortada rente (D-2, D-3). */
export function analyzeFigure(mask: AlphaMask): SpotCharacterFigure {
  const spans = rowSpansOf(mask);
  const row = neckRowOf(spans);
  const neckRatio = row === null ? MC_BODY_TILE_MIN_FACE_FRACTION : round(row / mask.height, 4);
  const neckRow = row ?? Math.floor(mask.height * neckRatio);
  return {
    width: mask.width,
    height: mask.height,
    neckRatio,
    face: faceOf(spans, mask.width, neckRatio, neckRow),
    defaults: defaultCutRatios(neckRatio),
    cutRange: {
      min: cutMinRatioOf(neckRatio),
      max: SPOT_CHARACTER_CUT_MAX,
    },
    bands: bandsOf(spans, mask.width),
  };
}
