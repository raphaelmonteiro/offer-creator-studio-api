import { randomUUID } from 'crypto';
import { freeTextBeat } from './spot-document.builder';
import {
  SpotBeat,
  SpotBox,
  SpotCoverageRegion,
  SpotDocument,
  SpotTextStyle,
} from './spot-document';
import { SpotRuleError } from './spot-errors';

/** Estilo fixo de texto por código em arte enviada (D38): DejaVu Sans escuro sobre branco. */
export const DEFAULT_TEXT_STYLE: SpotTextStyle = {
  fontFamily: 'DejaVu Sans',
  weight: 700,
  colorHex: '#111111',
  bgHex: '#FFFFFF',
  align: 'center',
};

/** Faixas do cartão inteiro (D37): preço = 30 % de baixo; nome = a faixa logo acima (25 %). */
const PRICE_STRIP = { from: 0.7, to: 1 } as const;
const NAME_STRIP = { from: 0.45, to: 0.7 } as const;

function strip(card: SpotBox, band: { from: number; to: number }): SpotBox {
  return {
    x: card.x,
    y: card.y + card.h * band.from,
    w: card.w,
    h: card.h * (band.to - band.from),
  };
}

function textRegion(
  kind: 'price' | 'name',
  box: SpotBox,
  offerBeatId: string,
  id: string,
): SpotCoverageRegion {
  return { id, kind, box, offerBeatId, layer: { source: 'text', textStyle: DEFAULT_TEXT_STYLE } };
}

/**
 * `update_offer` no documento (design 11.2 e D37): a oferta ganha o snapshot novo e as camadas
 * da oferta passam a ser desenhadas por código (`text`, e `image` para a foto do produto novo).
 * Sem região `price` própria, o preço sai numa faixa de 30 % do cartão (a região `photo` da
 * oferta); produto novo escreve também o nome (faixa acima) e troca a foto do cartão inteiro.
 * Oferta sem nenhuma região ligada é recusada: não há onde redesenhar (422).
 */
export function updateOfferInDocument(
  document: SpotDocument,
  args: { offerBeatId: string; next: SpotBeat; productChanged: boolean },
  newId: () => string = randomUUID,
): SpotDocument {
  const regions = document.coverage.regions.map((region) => ({ ...region }));
  const linked = regions.filter((region) => region.offerBeatId === args.offerBeatId);
  const price = linked.find((region) => region.kind === 'price');
  const name = linked.find((region) => region.kind === 'name');
  const card = linked.find((region) => region.kind === 'photo');
  if (!price && !card) {
    throw new SpotRuleError(
      'SPOT_OFFER_REGION_MISSING',
      'Marque na arte o cartão ou o preço desta oferta para poder trocar o valor no vídeo.',
      { offerBeatId: args.offerBeatId },
    );
  }
  const added: SpotCoverageRegion[] = [];
  if (price)
    price.layer = { source: 'text', textStyle: price.layer.textStyle ?? DEFAULT_TEXT_STYLE };
  else if (card)
    added.push(textRegion('price', strip(card.box, PRICE_STRIP), args.offerBeatId, newId()));
  if (args.productChanged) {
    if (name)
      name.layer = { source: 'text', textStyle: name.layer.textStyle ?? DEFAULT_TEXT_STYLE };
    else if (card)
      added.push(textRegion('name', strip(card.box, NAME_STRIP), args.offerBeatId, newId()));
    if (card) card.layer = { source: 'image' };
  }
  return {
    ...document,
    beats: document.beats.map((beat) => (beat.id === args.offerBeatId ? args.next : beat)),
    coverage: { ...document.coverage, regions: [...regions, ...added] },
  };
}

/** `edit_script`: troca o texto (mantém o id do beat) ou cria o beat que não existia; guarda de preço (422). */
export function editScriptInDocument(
  document: SpotDocument,
  edits: { opening?: string; closing?: string },
): SpotDocument {
  let beats = [...document.beats];
  for (const field of ['opening', 'closing'] as const) {
    const text = edits[field];
    if (text === undefined) continue;
    const fresh = freeTextBeat(field, text);
    if (!fresh || fresh.kind === 'offer') continue;
    const at = beats.findIndex((beat) => beat.kind === field);
    if (at >= 0) beats[at] = { ...fresh, id: beats[at].id };
    else beats = field === 'opening' ? [fresh, ...beats] : [...beats, fresh];
  }
  return { ...document, beats };
}

export interface ClipWindowPx {
  scale: number;
  dx: number;
  dy: number;
  score?: number;
}

/**
 * Janela do clipe herdada por uma região nova (`set_region`): escala igual, deslocamento
 * proporcional ao tamanho novo da região em px (o conteúdo do clipe é o mesmo).
 */
export function scaleWindow(
  window: ClipWindowPx | undefined,
  from: { w: number; h: number },
  to: { w: number; h: number },
): ClipWindowPx | undefined {
  if (!window) return undefined;
  return {
    ...window,
    dx: Math.round(window.dx * (to.w / from.w)),
    dy: Math.round(window.dy * (to.h / from.h)),
  };
}
