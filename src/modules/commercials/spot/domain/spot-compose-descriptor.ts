/**
 * Descritor da peça composta (modo "Compor a peça", change 56), `schemaVersion: 1`: o contrato está no `design.md`
 * da change. É a forma já normalizada (`normalizeComposeDescriptor`): campos opcionais viram `null`, cores em
 * maiúsculas, `align` com o padrão do tipo e preço "24,90". Os DTOs de entrada ficam em `dto/spot-compose-*.dto.ts`.
 */
import type { SpotPieceFormat } from './spot-piece-layout';
import type { SpotComposeTextSize } from './spot-compose-limits';

export const SPOT_COMPOSE_SCHEMA_VERSION = 1;

export const SPOT_COMPOSE_BLOCK_TYPES = [
  'background',
  'header',
  'offers',
  'footer',
  'character',
] as const;
export type SpotComposeBlockType = (typeof SPOT_COMPOSE_BLOCK_TYPES)[number];

export const SPOT_COMPOSE_ARRANGEMENTS = [
  'highlight',
  'grid_footer',
  'bust_top',
  'piccin',
  'blank',
] as const;
export type SpotComposeArrangement = (typeof SPOT_COMPOSE_ARRANGEMENTS)[number];

export const SPOT_COMPOSE_ELEMENT_KINDS = [
  'logo',
  'slogan',
  'text',
  'address',
  'phone',
  'validity',
  'image',
] as const;
export type SpotComposeElementKind = (typeof SPOT_COMPOSE_ELEMENT_KINDS)[number];

export const SPOT_COMPOSE_ALIGNS = ['left', 'center', 'right'] as const;
export type SpotComposeAlign = (typeof SPOT_COMPOSE_ALIGNS)[number];

export const SPOT_COMPOSE_CARD_MODELS = ['red_seal', 'yellow_seal', 'black_seal'] as const;
export type SpotComposeCardModel = (typeof SPOT_COMPOSE_CARD_MODELS)[number];

export const SPOT_COMPOSE_FRAMINGS = ['full', 'half_body', 'bust', 'edge_cut'] as const;
export type SpotComposeFraming = (typeof SPOT_COMPOSE_FRAMINGS)[number];

export const SPOT_COMPOSE_EDGES = ['top', 'bottom', 'left', 'right'] as const;
export type SpotComposeEdge = (typeof SPOT_COMPOSE_EDGES)[number];

export const SPOT_COMPOSE_CORNERS = ['square', 'rounded'] as const;
export type SpotComposeCorners = (typeof SPOT_COMPOSE_CORNERS)[number];

export const SPOT_COMPOSE_SPEECH_SOURCES = ['suggested', 'operator'] as const;
export type SpotComposeSpeechSource = (typeof SPOT_COMPOSE_SPEECH_SOURCES)[number];

/** Fração da peça (0..1), origem no canto superior esquerdo; o personagem pode passar da borda. */
export interface SpotComposeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpotComposeGradient {
  from: string;
  to: string;
  angleDeg: number;
}

export type SpotComposeFill =
  | { kind: 'solid'; color: string }
  | ({ kind: 'gradient' } & SpotComposeGradient)
  | { kind: 'ai'; imageId: string }
  /** Imagem importada da galeria, inteira na peça (sem corte); `color` preenche o que sobrar. */
  | { kind: 'image'; imageId: string; color: string };

export type SpotComposeBand =
  | { kind: 'none' }
  | { kind: 'solid'; color: string; corners: SpotComposeCorners }
  | ({ kind: 'gradient'; corners: SpotComposeCorners } & SpotComposeGradient);

export interface SpotComposeSpeechLine {
  text: string;
  source: SpotComposeSpeechSource;
}

export interface SpotComposeSpeech {
  opening: SpotComposeSpeechLine;
  closing: SpotComposeSpeechLine;
}

/** Elemento do topo ou do rodapé; o `rect` é em coordenadas da peça. O logo e a imagem não têm texto, cor, tamanho nem `align`. */
export type SpotComposeElement =
  | { id: string; kind: 'logo'; rect: SpotComposeRect; visible: boolean }
  /** `imageId` é uma foto da galeria. */
  | { id: string; kind: 'image'; rect: SpotComposeRect; visible: boolean; imageId: string }
  | {
      id: string;
      kind: Exclude<SpotComposeElementKind, 'logo' | 'image'>;
      rect: SpotComposeRect;
      visible: boolean;
      text: string;
      color: string;
      size: SpotComposeTextSize;
      align: SpotComposeAlign;
    };

/** Ajuste manual das peças de um card, em fração dele; peça ausente segue o modelo. */
export interface SpotComposeCardAdjust {
  badge?: { x: number; y: number; s?: number };
  name?: { x: number; y: number; w?: number; s?: number };
  photo?: { zoom?: number; pan?: { x: number; y: number; loose?: true } };
}

/**
 * Uma cópia da foto que o operador soltou do arranjo: `index` é o número da cópia menos um; `x`, `y` e `w` são fração
 * do card (canto superior esquerdo e largura). A altura não é gravada: sai de `w` e da proporção da foto.
 */
export interface SpotComposePlacedCopy {
  index: number;
  x: number;
  y: number;
  w: number;
}

/** Cópias da foto do card ("pague 2 leve 3"): ausente é uma só foto, e `{ count: 1 }` nunca é gravado. */
export interface SpotComposeImageCopies {
  count: 2 | 3 | 4 | 5 | 6;
  /** Empilhadas em vez de lado a lado; ausente é lado a lado. */
  stacked?: true;
  /** As cópias soltas, em ordem crescente de `index`; ausente é "todas seguem o arranjo". Nunca vazia. */
  placed?: SpotComposePlacedCopy[];
}

export interface SpotComposeCard {
  id: string;
  /** `null`: card ainda sem foto. */
  galleryImageId: string | null;
  name: string;
  /** "24,90" depois da normalização. */
  price: string;
  originalPrice: string | null;
  unit: string | null;
  badge: string | null;
  /** 1..n sem buraco, ou `null` ("só na tela"). */
  spokenOrder: number | null;
  rect: SpotComposeRect;
  adjust?: SpotComposeCardAdjust;
  /** Fora de `adjust`: é conteúdo do card, não arranjo à mão (não segue o "Voltar ao modelo"). */
  imageCopies?: SpotComposeImageCopies;
}

export interface SpotComposeCutTouches {
  kind: 'piece_edge' | 'block_edge';
  edge: SpotComposeEdge;
  /** Só em `block_edge`. */
  blockId?: string;
}

interface SpotComposeBlockBase {
  id: string;
  rect: SpotComposeRect;
  z: number;
  visible: boolean;
}

export interface SpotComposeBackgroundBlock extends SpotComposeBlockBase {
  type: 'background';
  fill: SpotComposeFill;
  ai: { prompt: string; generatedIds: string[] };
}

export interface SpotComposeHeaderBlock extends SpotComposeBlockBase {
  type: 'header';
  band: SpotComposeBand;
  sloganInOpening: boolean;
  elements: SpotComposeElement[];
}

/** A cópia do card do cliente escolhido (change 64): `snapshot` é `{ theme, fonts }`, opaco para o servidor. */
export interface SpotComposeClientCard {
  id: string;
  name: string;
  lookHash: string;
  capturedAt: string;
  snapshot: Record<string, unknown>;
}

export interface SpotComposeOffersBlock extends SpotComposeBlockBase {
  type: 'offers';
  panel: { enabled: boolean; color: string; corners: SpotComposeCorners };
  style: {
    model: SpotComposeCardModel;
    cardBg: string;
    /** Card sem fundo; ausente é o fundo `cardBg`. */
    cardTransparent?: true;
    sealBg: string;
    priceColor: string;
    showOriginalPrice: boolean;
    showUnit: boolean;
    showBadge: boolean;
    layout?: SpotComposeCardAdjust;
    /** Cópia do card do cliente; ausente é "sem card do cliente" e não entra no hash. */
    clientCard?: SpotComposeClientCard;
  };
  cards: SpotComposeCard[];
}

export interface SpotComposeFooterBlock extends SpotComposeBlockBase {
  type: 'footer';
  band: SpotComposeBand;
  addressValidityInClosing: boolean;
  elements: SpotComposeElement[];
}

export interface SpotComposeCharacterBlock extends SpotComposeBlockBase {
  type: 'character';
  kitId: string;
  bibleVersion: number;
  framing: SpotComposeFraming;
  cut: { ratio: number | null; touches: SpotComposeCutTouches | null };
}

export type SpotComposeBlock =
  | SpotComposeBackgroundBlock
  | SpotComposeHeaderBlock
  | SpotComposeOffersBlock
  | SpotComposeFooterBlock
  | SpotComposeCharacterBlock;

/** O que o operador mudou nos destaques do vídeo. Por padrão o produto falado é destacado (`offers`) e o logo no fechamento não (`logo`). */
export interface SpotComposeHighlight {
  offers?: false;
  logo?: true;
}

export interface SpotComposeDescriptor {
  schemaVersion: typeof SPOT_COMPOSE_SCHEMA_VERSION;
  format: SpotPieceFormat;
  clientId: string | null;
  arrangement: SpotComposeArrangement | null;
  speech: SpotComposeSpeech;
  highlight?: SpotComposeHighlight;
  blocks: SpotComposeBlock[];
}
