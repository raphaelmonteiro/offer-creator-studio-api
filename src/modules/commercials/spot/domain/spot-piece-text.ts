/**
 * Tipografia da peça montada, PURA (D55): larguras da DejaVu Sans Bold por tabela (sem medir no
 * render, determinístico), quebra do nome em até 2 linhas, etiqueta de preço e cor de contraste.
 */

export const SPOT_PIECE_FONT = 'DejaVu Sans';
/** Fonte do preço (base 1080 px de largura): nunca abaixo disto, salvo caixa que não comporte. */
export const SPOT_PRICE_MIN_FONT_PX = 40;
const NAME_MIN_FONT_PX = 18;
const NAME_MAX_FONT_PX = 46;
const LINE_HEIGHT = 1.15;

const NARROW = new Set("il.,:;'!|j".split(''));
const MEDIUM = new Set('ftrI()[]/- '.split(''));
const WIDE = new Set('mwMW'.split(''));

/** Largura de um caractere em em (aproximação conservadora da DejaVu Sans Bold). */
export function charWidthEm(char: string): number {
  const base = char.normalize('NFD').charAt(0);
  if (base === ' ') return 0.348;
  if (/\d/.test(base)) return 0.696;
  if (NARROW.has(base)) return 0.38;
  if (WIDE.has(base)) return base === 'm' ? 1.04 : base === 'w' ? 0.92 : 1.0;
  if (MEDIUM.has(base)) return 0.5;
  return base === base.toUpperCase() && base !== base.toLowerCase() ? 0.8 : 0.69;
}

export function textWidthEm(text: string): number {
  let total = 0;
  for (const char of text) total += charWidthEm(char);
  return total;
}

/** Caractere proibido em XML 1.0 (quebra o SVG do sharp): controles exceto TAB/LF/CR, U+FFFE e U+FFFF. */
export function isXmlForbiddenChar(char: string): boolean {
  const code = char.charCodeAt(0);
  if (code === 0xfffe || code === 0xffff) return true;
  return code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d;
}

export function hasXmlForbiddenChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) if (isXmlForbiddenChar(text[i])) return true;
  return false;
}

export function escapeXml(text: string): string {
  return [...text]
    .filter((char) => !isXmlForbiddenChar(char))
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Luminância relativa (0..1) de '#RRGGBB'. */
export function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Tinta do texto sobre o fundo (preto ou branco pela luminância) e a cor oposta da etiqueta. */
export function inkFor(backgroundHex: string): { ink: string; paper: string } {
  return luminance(backgroundHex) > 0.4
    ? { ink: '#111111', paper: '#FFFFFF' }
    : { ink: '#FFFFFF', paper: '#111111' };
}

const UNIT_TOKEN = /^(kg|kgs|g|gr|mg|l|lt|lts|ml|un|unid|und|cx|pct|pc)$/i;
const NUMBER_TOKEN = /^\d+([.,]\d+)?$/;

/** Unidade ("kg", "L", "g") nunca fica sozinha: junta ao número anterior ("5 kg" é uma palavra só). */
export function glueUnits(words: string[]): string[] {
  const out: string[] = [];
  for (const word of words) {
    const prev = out[out.length - 1];
    if (prev !== undefined && UNIT_TOKEN.test(word) && NUMBER_TOKEN.test(prev.split(' ').pop()!)) {
      out[out.length - 1] = `${prev} ${word}`;
    } else {
      out.push(word);
    }
  }
  return out;
}

function wrapWords(words: string[], maxEm: number, maxLines: number): string[] | null {
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (textWidthEm(candidate) <= maxEm) {
      current = candidate;
    } else if (!current || lines.length + 1 >= maxLines) {
      return null;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines.length <= maxLines ? lines : null;
}

function ellipsize(text: string, maxEm: number): string {
  if (textWidthEm(text) <= maxEm) return text;
  let out = text;
  while (out.length > 1 && textWidthEm(`${out}…`) > maxEm) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

export interface FittedName {
  lines: string[];
  fontPx: number;
}

/** Maior tamanho (passo 2 px) em que o nome cabe na caixa em até 2 linhas; no mínimo, reticências. */
export function fitName(name: string, boxWpx: number, boxHpx: number): FittedName {
  const words = glueUnits(name.trim().split(/\s+/));
  const top = Math.min(NAME_MAX_FONT_PX, Math.floor(boxHpx / LINE_HEIGHT));
  for (let font = top; font >= NAME_MIN_FONT_PX; font -= 2) {
    const maxLines = Math.min(2, Math.floor(boxHpx / (font * LINE_HEIGHT)));
    const lines = maxLines >= 1 ? wrapWords(words, boxWpx / font, maxLines) : null;
    if (lines) return { lines, fontPx: font };
  }
  const font = Math.max(NAME_MIN_FONT_PX, Math.min(top, NAME_MIN_FONT_PX));
  const maxLines = Math.max(1, Math.min(2, Math.floor(boxHpx / (font * LINE_HEIGHT))));
  const budget = boxWpx / font;
  const wrapped = wrapWords(words, budget, maxLines) ?? [
    ...(maxLines > 1 ? firstLineThenRest(words, budget) : [ellipsize(words.join(' '), budget)]),
  ];
  return { lines: wrapped, fontPx: font };
}

function firstLineThenRest(words: string[], budget: number): string[] {
  let first = '';
  let index = 0;
  while (index < words.length && textWidthEm(`${first} ${words[index]}`.trim()) <= budget) {
    first = `${first} ${words[index]}`.trim();
    index += 1;
  }
  if (!first) return [ellipsize(words.join(' '), budget)];
  return [first, ellipsize(words.slice(index).join(' '), budget)];
}

export interface PriceLabel {
  main: string;
  unit: string | null;
  mainPx: number;
  unitPx: number;
}

/** "R$ 24,90" + unidade em sufixo menor ("/ kg"); a fonte do preço parte da altura e não cai de 40 px. */
export function priceLabel(
  price: string,
  unit: string | null,
  boxWpx: number,
  boxHpx: number,
): PriceLabel {
  const main = `R$ ${price}`;
  const suffix = unit ? (unit.startsWith('/') ? unit : `/ ${unit}`) : '';
  const totalEm = textWidthEm(main) + (suffix ? 0.348 + 0.5 * textWidthEm(suffix) : 0);
  const wanted = Math.max(SPOT_PRICE_MIN_FONT_PX, Math.floor(boxHpx * 0.62));
  const size = Math.max(
    SPOT_PRICE_MIN_FONT_PX,
    Math.min(wanted, Math.floor((boxWpx * 0.92) / totalEm)),
  );
  if (!unit) return { main, unit: null, mainPx: size, unitPx: 0 };
  const room = boxWpx * 0.92 - textWidthEm(`${main} `) * size;
  let unitPx = Math.floor(size * 0.5);
  while (unitPx > 14 && textWidthEm(suffix) * unitPx > room) unitPx -= 2;
  const text = textWidthEm(suffix) * unitPx > room ? ellipsize(suffix, room / unitPx) : suffix;
  return { main, unit: text, mainPx: size, unitPx };
}
