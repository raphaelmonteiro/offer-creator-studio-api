import { numeroPorExtenso, parsePreco, precoPorExtenso } from '../../domain/mc-preco-extenso';
import type { SttWord } from '../../../../shared/providers/elevenlabs-stt.provider';
import type { SpotCompiledBeat, SpotCompiledWarning } from './spot-compiled';

/** Folga (ms) em volta da janela de cada beat ao recortar as palavras do STT (design 10.3). */
export const SPOKEN_WINDOW_PAD_MS = 150;
/** Fração mínima dos tokens do nome (≥ 3 letras) que precisa aparecer na fala. */
export const SPOKEN_NAME_MIN_RATIO = 0.8;

export interface SpokenBeat {
  beatId: string;
  kind: 'opening' | 'offer' | 'closing';
  startMs: number;
  endMs: number;
  /** Só oferta: o que o catálogo manda falar. */
  name?: string;
  price?: string;
}

const strip = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Texto → tokens comparáveis: minúsculas, sem acento nem pontuação; "R$ 24,90" e "24,90" viram
 * o preço por extenso e os demais números inteiros viram extenso (o STT escreve como quiser).
 */
export function spokenTokens(text: string): string[] {
  const withPrices = text.replace(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*|\d+)[,](\d{1,2})\b/gi, (m) => {
    const parsed = parsePreco(m);
    return parsed ? ` ${precoPorExtenso(m.replace(/r\$/i, '').trim())} ` : m;
  });
  const withNumbers = withPrices.replace(/\d+/g, (n) => ` ${numeroPorExtenso(Number(n))} `);
  return strip(withNumbers)
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** `needle` aparece inteira, contígua e em ordem dentro de `haystack`. */
export function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0) return true;
  for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    if (needle.every((token, k) => haystack[i + k] === token)) return true;
  }
  return false;
}

/** Palavras do STT cujo meio cai na janela do beat (± folga); palavra sem tempo fica de fora. */
export function wordsInWindow(words: SttWord[], startMs: number, endMs: number): SttWord[] {
  const from = (startMs - SPOKEN_WINDOW_PAD_MS) / 1000;
  const to = (endMs + SPOKEN_WINDOW_PAD_MS) / 1000;
  return words.filter((w) => {
    if (w.type !== 'word' || w.start == null || w.end == null) return false;
    const mid = (w.start + w.end) / 2;
    return mid >= from && mid <= to;
  });
}

function nameOk(name: string, heard: string[]): boolean | null {
  const tokens = spokenTokens(name).filter((t) => t.length >= 3);
  if (tokens.length === 0) return null;
  const present = tokens.filter((t) => heard.includes(t)).length;
  return present / tokens.length >= SPOKEN_NAME_MIN_RATIO;
}

/**
 * Compara o que o STT ouviu com o catálogo, beat a beat: preço = a sequência de tokens de
 * `precoPorExtenso(price)` aparece inteira e em ordem; nome = ≥ 80 % dos tokens. Abertura e
 * fechamento não têm conferência (texto livre, sem preço).
 */
export function checkSpoken(
  words: SttWord[],
  beats: SpokenBeat[],
): Map<string, NonNullable<SpotCompiledBeat['spokenCheck']>> {
  const out = new Map<string, NonNullable<SpotCompiledBeat['spokenCheck']>>();
  for (const beat of beats) {
    if (beat.kind !== 'offer') continue;
    const slice = wordsInWindow(words, beat.startMs, beat.endMs);
    const heard = spokenTokens(slice.map((w) => w.text).join(' '));
    out.set(beat.beatId, {
      priceOk: beat.price
        ? containsSequence(heard, spokenTokens(precoPorExtenso(beat.price)))
        : null,
      nameOk: beat.name ? nameOk(beat.name, heard) : null,
      heard: slice
        .map((w) => w.text)
        .join(' ')
        .trim(),
    });
  }
  return out;
}

/** Avisos pt-BR da conferência (nunca bloqueiam sozinhos; o operador decide e pode vetar a tomada). */
export function spokenWarnings(
  checks: Map<string, NonNullable<SpotCompiledBeat['spokenCheck']>>,
  names: Map<string, string>,
): SpotCompiledWarning[] {
  const warnings: SpotCompiledWarning[] = [];
  for (const [beatId, check] of checks) {
    const name = names.get(beatId) ?? 'a oferta';
    if (check.priceOk === false) {
      warnings.push({
        code: 'SPOKEN_PRICE_MISMATCH',
        beatId,
        message: `Na fala, o preço de ${name} saiu diferente do catálogo. Gere a fala de novo.`,
      });
    }
    if (check.nameOk === false) {
      warnings.push({
        code: 'SPOKEN_NAME_MISMATCH',
        beatId,
        message: `Na fala, o nome de ${name} saiu diferente do catálogo. Confira ou gere a fala de novo.`,
      });
    }
  }
  return warnings;
}
