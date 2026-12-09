import { SPOT_PIECE_NAME_MAX, SPOT_PIECE_UNIT_MAX } from './spot-piece-descriptor';
import { SPOT_PIECE_SIZE, SpotPieceFormat } from './spot-piece-layout';

/**
 * Constantes do modo "Compor a peça" (change 56; D-13, D-15, D-16). Os limites que vêm de variável
 * (`cardsMax`, `aiBackgroundsMax`, `spokenMax`) são montados em `spot-config-view.ts`.
 */

export const SPOT_COMPOSE_DEFAULT_FORMAT: SpotPieceFormat = '9:16';

/** Formatos da peça composta (os ids de `SPOT_PIECE_FORMATS`, com o padrão primeiro) e o rótulo de cada um. */
export const SPOT_COMPOSE_FORMATS: ReadonlyArray<{
  id: SpotPieceFormat;
  label: string;
  width: number;
  height: number;
}> = [
  { id: '9:16', label: '9:16 · Story', ...pixels('9:16') },
  { id: '4:5', label: '4:5 · Feed', ...pixels('4:5') },
];

function pixels(format: SpotPieceFormat): { width: number; height: number } {
  return { width: SPOT_PIECE_SIZE[format].widthPx, height: SPOT_PIECE_SIZE[format].heightPx };
}

/** Mínimo do logo (largura) e do personagem inteiro (altura), em % da peça. */
export const SPOT_COMPOSE_LOGO_MIN_WIDTH_PCT = 20;
export const SPOT_COMPOSE_CHARACTER_MIN_HEIGHT_PCT = 18;

export const SPOT_COMPOSE_TEXT_SIZES = ['P', 'M', 'G'] as const;
export type SpotComposeTextSize = (typeof SPOT_COMPOSE_TEXT_SIZES)[number];

/** Tamanho de cada tipo de texto, em % da altura da peça. */
export const SPOT_COMPOSE_TEXT_SIZE_PCT: Record<
  'slogan' | 'headerText' | 'address' | 'phone' | 'footerText' | 'validity',
  Record<SpotComposeTextSize, number>
> = {
  slogan: { P: 4.0, M: 5.0, G: 6.5 },
  headerText: { P: 4.0, M: 5.0, G: 6.5 },
  address: { P: 3.0, M: 3.8, G: 4.9 },
  phone: { P: 3.0, M: 3.8, G: 4.9 },
  footerText: { P: 3.0, M: 3.8, G: 4.9 },
  validity: { P: 2.7, M: 3.4, G: 4.4 },
};

/** Limites de texto, em caracteres. */
export const SPOT_COMPOSE_TEXT_MAX = {
  title: 120,
  slogan: 60,
  text: 60,
  address: 80,
  phone: 20,
  validity: 60,
  cardName: SPOT_PIECE_NAME_MAX,
  cardUnit: SPOT_PIECE_UNIT_MAX,
  cardBadge: 16,
  /** Cabe uma fala de 30 s (15 caracteres por segundo) numa só das duas. */
  opening: 450,
  closing: 450,
  aiPrompt: 300,
} as const;

/** Textos livres por bloco (topo e rodapé). */
export const SPOT_COMPOSE_FREE_TEXTS_MAX = 3;

/** Imagens importadas por bloco (topo e rodapé). */
export const SPOT_COMPOSE_IMAGES_MAX = 3;

/** Limites de forma do descritor (400), antes de qualquer regra: o 13º card e a 7ª oferta falada não entram aqui (D-29). */
export const SPOT_COMPOSE_SHAPE_MAX = {
  blocks: 5,
  elementsPerBlock: 10,
  cards: 50,
  generatedIds: 50,
} as const;

/** Cor `#RRGGBB` (400 quando fora do padrão); a normalização põe em maiúsculas. */
export const SPOT_COMPOSE_HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;

/** Tolerância do "dentro do quadro" (D-17: `SPOT_COMPOSE_OUT_OF_FRAME`). */
export const SPOT_COMPOSE_FRAME_TOLERANCE = 0.001;

/**
 * Cópia do card do cliente em `style.clientCard` (change 64): o `snapshot` cabe em 65 536 bytes de JSON em UTF-8 (D-10,
 * opção 1; acima disso é 400), o nome vai até 120 caracteres, o `lookHash` são 16 hexadecimais minúsculos e o
 * `capturedAt` é a hora UTC que `toISOString()` escreve.
 */
export const SPOT_COMPOSE_CLIENT_CARD_SNAPSHOT_MAX_BYTES = 65_536;
export const SPOT_COMPOSE_CLIENT_CARD_NAME_MAX = 120;
export const SPOT_COMPOSE_CLIENT_CARD_HASH_PATTERN = /^[0-9a-f]{16}$/;
export const SPOT_COMPOSE_CLIENT_CARD_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
