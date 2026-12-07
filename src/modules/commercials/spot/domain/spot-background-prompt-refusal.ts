import { findPriceValueInText } from './spot-script-guard';

/** O que a descrição do fundo pede e o fundo não leva (change 58, D-7): preço, texto escrito, logo ou pessoa. */
export type SpotBackgroundRefusalCategory = 'price' | 'text' | 'logo' | 'person';

export interface SpotBackgroundRefusal {
  category: SpotBackgroundRefusalCategory;
  /** O trecho que a descrição trouxe, como foi escrito (o preço, o texto entre aspas ou a palavra). */
  match: string;
}

/** Palavras (já sem acento e em minúsculas) de cada categoria; um termo com duas palavras é uma frase fixa. */
const TEXT_TERMS: readonly string[][] = [
  ['oferta', 'escrita'],
  ...[
    'escrito',
    'escrita',
    'escritos',
    'escritas',
    'escrever',
    'escreva',
    'texto',
    'textos',
    'frase',
    'frases',
    'letreiro',
    'letreiros',
    'palavra',
    'palavras',
    'letras',
    'titulo',
    'titulos',
    'slogan',
    'slogans',
  ].map((word) => [word]),
];
const LOGO_TERMS = [
  'logo',
  'logos',
  'logotipo',
  'logotipos',
  'logomarca',
  'logomarcas',
  'marca',
  'marcas',
].map((word) => [word]);
const PERSON_TERMS = [
  'pessoa',
  'pessoas',
  'gente',
  'homem',
  'homens',
  'mulher',
  'mulheres',
  'menino',
  'meninos',
  'menina',
  'meninas',
  'crianca',
  'criancas',
  'rosto',
  'rostos',
  'familia',
  'familias',
  'vendedor',
  'vendedores',
  'vendedora',
  'vendedoras',
  'personagem',
  'personagens',
  'mascote',
  'mascotes',
].map((word) => [word]);

/** Palavras que desfazem o pedido quando vêm até 3 palavras antes do termo; "nada de" conta pela palavra "de". */
const NEGATORS = new Set(['sem', 'nenhum', 'nenhuma', 'nao']);
const NEGATION_REACH = 3;

/** Texto entre aspas duplas retas, curvas ou francesas: o grupo capturado é o texto de dentro. */
const QUOTED = /"([^"]+)"|“([^”]+)”|«([^»]+)»/;

interface Word {
  /** Sem acento e em minúsculas. */
  key: string;
  start: number;
  end: number;
}

interface Found {
  match: string;
  at: number;
}

const normalize = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function wordsOf(prompt: string): Word[] {
  return [...prompt.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({
    key: normalize(m[0]),
    start: m.index as number,
    end: (m.index as number) + m[0].length,
  }));
}

/** O último índice de cada negador: "sem", "nenhum", "nenhuma", "não" e o "de" de "nada de". */
function negatorEnds(words: Word[]): number[] {
  return words.flatMap((word, index) => {
    const isNadaDe = word.key === 'de' && words[index - 1]?.key === 'nada';
    return NEGATORS.has(word.key) || isNadaDe ? [index] : [];
  });
}

/** O termo está desfeito quando um negador termina de 1 a 3 palavras antes da primeira palavra dele. */
const isNegated = (negators: number[], at: number): boolean =>
  negators.some((end) => at - end >= 1 && at - end <= NEGATION_REACH);

const termAt = (words: Word[], at: number, term: readonly string[]): boolean =>
  term.every((key, offset) => words[at + offset]?.key === key);

/** O primeiro termo da lista que a descrição pede e nenhuma negação desfaz. */
function findTerm(prompt: string, terms: readonly string[][]): Found | null {
  const words = wordsOf(prompt);
  const negators = negatorEnds(words);
  for (let at = 0; at < words.length; at += 1) {
    const term = terms.find((candidate) => termAt(words, at, candidate));
    if (term && !isNegated(negators, at)) {
      const last = words[at + term.length - 1];
      return { match: prompt.slice(words[at].start, last.end), at: words[at].start };
    }
  }
  return null;
}

/** O primeiro trecho entre aspas: texto pedido de forma explícita, que nenhuma negação desfaz. */
function findQuoted(prompt: string): Found | null {
  const quoted = QUOTED.exec(prompt);
  if (!quoted) return null;
  return { match: (quoted[1] ?? quoted[2] ?? quoted[3]).trim(), at: quoted.index };
}

const earliest = (a: Found | null, b: Found | null): Found | null => {
  if (!a || !b) return a ?? b;
  return a.at <= b.at ? a : b;
};

/**
 * A recusa da descrição do fundo, ou `null` quando ela passa. A ordem das categorias é a de D-7: preço (só o valor com número que
 * `findPriceValueInText` acha, D-22: "real" ou "centavos" soltos passam), texto, logo e pessoa; dentro de cada uma vale o trecho que
 * aparece primeiro. A comparação ignora acento e maiúsculas, e a palavra que vem até 3 palavras depois de "sem",
 * "nenhum", "nenhuma", "nada de" ou "não" não conta. Preço e texto entre aspas não têm negação.
 */
export function refuseBackgroundPrompt(prompt: string): SpotBackgroundRefusal | null {
  const price = findPriceValueInText(prompt);
  if (price) return { category: 'price', match: price };
  const text = earliest(findQuoted(prompt), findTerm(prompt, TEXT_TERMS));
  if (text) return { category: 'text', match: text.match };
  const logo = findTerm(prompt, LOGO_TERMS);
  if (logo) return { category: 'logo', match: logo.match };
  const person = findTerm(prompt, PERSON_TERMS);
  return person ? { category: 'person', match: person.match } : null;
}

/** A mensagem pt-BR da D-7 para a recusa; é a mesma que a tela mostra sob "Descreva o fundo". */
export function spotBackgroundRefusalMessage(refusal: SpotBackgroundRefusal): string {
  const tail = `Tire da descrição: "${refusal.match}".`;
  if (refusal.category === 'logo') {
    return `O fundo não leva logo. O logo do cliente vai no cabeçalho. ${tail}`;
  }
  if (refusal.category === 'person') {
    return `O fundo não leva pessoas. O personagem entra por cima, na parte Personagem. ${tail}`;
  }
  return `O fundo não leva texto nem preço. Eles vão nos cards, no cabeçalho e no rodapé. ${tail}`;
}
