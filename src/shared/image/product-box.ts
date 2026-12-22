import * as sharp from 'sharp';
import { MAX_INPUT_PIXELS } from './max-input-pixels';
import { bboxOf, emptyRaster, Raster } from './raster';

/**
 * Onde o produto está dentro de uma foto, por conta sobre os pixels (sem IA e sem serviço pago): a caixa em frações do
 * arquivo já em pé (a orientação da câmera aplicada, como o navegador mostra) e o tipo de fundo.
 */

export type ProductBackground = 'transparent' | 'plain' | 'scene';

/** `x` e `w` em frações da largura, `y` e `h` em frações da altura, com até 4 casas. */
export interface FractionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ProductBox {
  box: FractionBox;
  background: ProductBackground;
}

/** A folga de cada lado, em fração do tamanho do produto, para não cortar sombra nem contorno. */
const PADDING = 0.02;
/** O lado maior da cópia medida: as frações não mudam, e uma foto de 40 milhões de pixels não ocupa 160 MB. */
const MEASURE_MAX_SIDE = 2000;
const MEASURE_TIMEOUT_SECONDS = 10;
/** Alfa abaixo disto é transparente; a foto é "de fundo transparente" quando mais de 0,5% dos pixels são. */
const CLEAR_ALPHA = 16;
const TRANSPARENT_SHARE = 0.005;
/** Fundo branco liso: a cor mediana da borda é clara e ao menos 60% da borda fica a até 16 níveis dela. */
const WHITE_FLOOR = 235;
const NEAR_BACKGROUND = 16;
const PLAIN_BORDER_SHARE = 0.6;

/** Os pixels RGBA da foto em pé, 4 bytes por pixel. */
interface Pixels {
  data: Buffer;
  width: number;
  height: number;
}

interface Ground {
  background: ProductBackground;
  /** O pixel que começa no byte `at` é do produto? */
  isProduct: (at: number) => boolean;
}

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

async function decode(input: string | Buffer): Promise<Pixels | null> {
  try {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(MEASURE_MAX_SIDE, MEASURE_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .ensureAlpha()
      .timeout({ seconds: MEASURE_TIMEOUT_SECONDS })
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

function isTransparent({ data }: Pixels): boolean {
  let clear = 0;
  for (let at = 3; at < data.length; at += 4) if (data[at] < CLEAR_ALPHA) clear += 1;
  return clear / (data.length / 4) > TRANSPARENT_SHARE;
}

/** O byte onde começa cada pixel das quatro bordas. */
function borderOf({ width, height }: Pixels): number[] {
  const border: number[] = [];
  for (let x = 0; x < width; x += 1) border.push(x * 4, ((height - 1) * width + x) * 4);
  for (let y = 0; y < height; y += 1) border.push(y * width * 4, (y * width + width - 1) * 4);
  return border;
}

/** O fundo claro e liso da borda, ou `null` em foto de cena. */
function plainGroundOf(pixels: Pixels): Ground | null {
  const { data } = pixels;
  const border = borderOf(pixels);
  const median = (channel: number): number => {
    const values = border.map((at) => data[at + channel]).sort((a, b) => a - b);
    return values[values.length >> 1];
  };
  const [red, green, blue] = [median(0), median(1), median(2)];
  // Roda uma vez por pixel: sem lista nem função por canal.
  const near = (at: number): boolean =>
    Math.abs(data[at] - red) <= NEAR_BACKGROUND &&
    Math.abs(data[at + 1] - green) <= NEAR_BACKGROUND &&
    Math.abs(data[at + 2] - blue) <= NEAR_BACKGROUND;
  const share = border.filter(near).length / border.length;
  if (Math.min(red, green, blue) < WHITE_FLOOR || share < PLAIN_BORDER_SHARE) return null;
  return { background: 'plain', isProduct: (at) => !near(at) };
}

function groundOf(pixels: Pixels): Ground | null {
  if (!isTransparent(pixels)) return plainGroundOf(pixels);
  return { background: 'transparent', isProduct: (at) => pixels.data[at + 3] >= CLEAR_ALPHA };
}

function maskOf({ width, height }: Pixels, isProduct: Ground['isProduct']): Raster {
  const mask = emptyRaster(width, height);
  for (let index = 0; index < mask.data.length; index += 1) {
    if (isProduct(index * 4)) mask.data[index] = 255;
  }
  return mask;
}

/** Um eixo da caixa com a folga, cortado na borda do arquivo, em frações: `[início, tamanho]`. */
function spanOf(start: number, length: number, total: number): [number, number] {
  const padding = length * PADDING;
  const from = round4(Math.max(0, start - padding) / total);
  const to = round4(Math.min(total, start + length + padding) / total);
  return [from, round4(to - from)];
}

/** O menor retângulo do produto com a folga; sem produto detectável, o arquivo inteiro. */
function boxOf(pixels: Pixels, isProduct: Ground['isProduct']): FractionBox {
  const found = bboxOf(maskOf(pixels, isProduct));
  if (!found) return { x: 0, y: 0, w: 1, h: 1 };
  const [x, w] = spanOf(found.x, found.w, pixels.width);
  const [y, h] = spanOf(found.y, found.h, pixels.height);
  return { x, y, w, h };
}

/**
 * A caixa do produto na foto (arquivo ou bytes). Fundo transparente ou branco liso: o menor retângulo com o produto e 2%
 * de folga; foto de cena: o arquivo inteiro. `null` quando não dá para ler (ausente, corrompida, grande demais ou lenta).
 */
export async function productBoxOf(input: string | Buffer): Promise<ProductBox | null> {
  const pixels = await decode(input);
  if (!pixels) return null;
  const ground = groundOf(pixels);
  if (!ground) return { box: { x: 0, y: 0, w: 1, h: 1 }, background: 'scene' };
  return { box: boxOf(pixels, ground.isProduct), background: ground.background };
}
