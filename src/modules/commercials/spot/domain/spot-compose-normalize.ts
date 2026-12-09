import type {
  SpotComposeBlockDto,
  SpotComposeDescriptorDto,
} from '../dto/spot-compose-descriptor.dto';
import type { SpotComposeBandDto, SpotComposeFillDto } from '../dto/spot-compose-paint.dto';
import type { SpotComposeCardDto } from '../dto/spot-compose-card.dto';
import type { SpotComposeClientCardDto } from '../dto/spot-compose-client-card.dto';
import type { SpotComposeOffersBlockDto } from '../dto/spot-compose-offers-block.dto';
import type { SpotComposeElementDto } from '../dto/spot-compose-element.dto';
import type { SpotComposeRectDto } from '../dto/spot-compose-rect.dto';
import type { SpotComposeCharacterBlockDto } from '../dto/spot-compose-character-block.dto';
import {
  SPOT_COMPOSE_SCHEMA_VERSION,
  SpotComposeAlign,
  SpotComposeBand,
  SpotComposeBlock,
  SpotComposeCardAdjust,
  SpotComposeCharacterBlock,
  SpotComposeClientCard,
  SpotComposeOffersBlock,
  SpotComposeCard,
  SpotComposeDescriptor,
  SpotComposeElement,
  SpotComposeElementKind,
  SpotComposeHighlight,
  SpotComposeImageCopies,
  SpotComposeFill,
  SpotComposePlacedCopy,
  SpotComposeRect,
} from './spot-compose-descriptor';
import { normalizeColor, normalizeTypedPrice } from './spot-piece-descriptor';

/** Alinhamento de cada tipo de texto quando o corpo não manda `align`: gravado e devolvido (D-26). */
const DEFAULT_ALIGN: Record<
  'header' | 'footer',
  Partial<Record<SpotComposeElementKind, SpotComposeAlign>>
> = {
  header: { slogan: 'right', text: 'center' },
  footer: { address: 'left', phone: 'left', validity: 'left', text: 'left' },
};

const rectOf = ({ x, y, w, h }: SpotComposeRectDto): SpotComposeRect => ({ x, y, w, h });

/** Vazio e só espaços valem como "sem valor". */
const textOrNull = (value: string | null | undefined): string | null => value?.trim() || null;

/** "24.9" vira "24,90"; o que não é preço fica como veio (aparado) para a regra do preço recusar (422). */
const priceOf = (raw: string): string => normalizeTypedPrice(raw) ?? raw.trim();

function fillOf(fill: SpotComposeFillDto): SpotComposeFill {
  if (fill.kind === 'solid') return { kind: 'solid', color: normalizeColor(fill.color) };
  if (fill.kind === 'ai') return { kind: 'ai', imageId: fill.imageId };
  if (fill.kind === 'image') {
    return { kind: 'image', imageId: fill.imageId, color: normalizeColor(fill.color) };
  }
  return {
    kind: 'gradient',
    from: normalizeColor(fill.from),
    to: normalizeColor(fill.to),
    angleDeg: fill.angleDeg,
  };
}

function bandOf(band: SpotComposeBandDto): SpotComposeBand {
  if (band.kind === 'none') return { kind: 'none' };
  if (band.kind === 'solid') {
    return { kind: 'solid', color: normalizeColor(band.color), corners: band.corners };
  }
  return {
    kind: 'gradient',
    from: normalizeColor(band.from),
    to: normalizeColor(band.to),
    angleDeg: band.angleDeg,
    corners: band.corners,
  };
}

function elementOf(element: SpotComposeElementDto, owner: 'header' | 'footer'): SpotComposeElement {
  const { id, rect, visible } = element;
  if (element.kind === 'logo') return { id, kind: 'logo', rect: rectOf(rect), visible };
  if (element.kind === 'image') {
    return { id, kind: 'image', rect: rectOf(rect), visible, imageId: element.imageId };
  }
  return {
    id,
    kind: element.kind,
    rect: rectOf(rect),
    visible,
    text: element.text.trim(),
    color: normalizeColor(element.color),
    size: element.size,
    align: (element.align as SpotComposeAlign | undefined) ?? DEFAULT_ALIGN[owner][element.kind],
  };
}

/** Objetos simples no lugar das instâncias do DTO, sem chaves vazias: o mesmo ajuste dá o mesmo descritor. */
const adjustOf = (adjust: SpotComposeCardAdjust): SpotComposeCardAdjust =>
  JSON.parse(JSON.stringify(adjust)) as SpotComposeCardAdjust;

/** A cópia como chegou (o `snapshot` é o mesmo objeto, sem aparar nem reordenar), em objeto simples e só com as cinco chaves. */
function clientCardOf(copy: SpotComposeClientCardDto): SpotComposeClientCard {
  const { id, name, lookHash, capturedAt, snapshot } = copy;
  return { id, name, lookHash, capturedAt, snapshot };
}

/** Uma cópia solta como objeto simples, as quatro chaves na ordem de sempre. */
const placedCopyOf = ({ index, x, y, w }: SpotComposePlacedCopy): SpotComposePlacedCopy => ({
  index,
  x,
  y,
  w,
});

/**
 * Objeto simples na forma canônica: `{ count }`, com `stacked: true` e `placed` só quando vieram, sem chave vazia
 * (o DTO já recusou o resto); as cópias soltas seguem na ordem recebida.
 */
const imageCopiesOf = ({
  count,
  stacked,
  placed,
}: SpotComposeImageCopies): SpotComposeImageCopies => ({
  count,
  ...(stacked === true ? { stacked } : {}),
  ...(placed ? { placed: placed.map(placedCopyOf) } : {}),
});

function cardOf(card: SpotComposeCardDto): SpotComposeCard {
  return {
    id: card.id,
    galleryImageId: card.galleryImageId,
    name: card.name.trim(),
    price: priceOf(card.price),
    originalPrice: textOrNull(card.originalPrice) === null ? null : priceOf(card.originalPrice),
    unit: textOrNull(card.unit),
    badge: textOrNull(card.badge),
    spokenOrder: card.spokenOrder ?? null,
    rect: rectOf(card.rect),
    ...(card.adjust ? { adjust: adjustOf(card.adjust) } : {}),
    ...(card.imageCopies ? { imageCopies: imageCopiesOf(card.imageCopies) } : {}),
  };
}

/** O estilo das ofertas: cores em maiúsculas, o ajuste manual em objeto simples e a cópia do card do cliente como chegou. */
function offersStyleOf(style: SpotComposeOffersBlockDto['style']): SpotComposeOffersBlock['style'] {
  return {
    ...style,
    cardBg: normalizeColor(style.cardBg),
    sealBg: normalizeColor(style.sealBg),
    priceColor: normalizeColor(style.priceColor),
    ...(style.layout ? { layout: adjustOf(style.layout) } : {}),
    ...(style.clientCard ? { clientCard: clientCardOf(style.clientCard) } : {}),
  };
}

function cutOf(cut: SpotComposeCharacterBlockDto['cut']): SpotComposeCharacterBlock['cut'] {
  const touches = cut.touches;
  return {
    ratio: cut.ratio ?? null,
    touches: touches
      ? {
          kind: touches.kind,
          edge: touches.edge,
          ...(touches.kind === 'block_edge' ? { blockId: touches.blockId } : {}),
        }
      : null,
  };
}

function blockOf(block: SpotComposeBlockDto): SpotComposeBlock {
  const base = { id: block.id, rect: rectOf(block.rect), z: block.z, visible: block.visible };
  switch (block.type) {
    case 'background':
      return {
        ...base,
        type: 'background',
        fill: fillOf(block.fill),
        ai: { prompt: block.ai.prompt.trim(), generatedIds: [...block.ai.generatedIds] },
      };
    case 'header':
      return {
        ...base,
        type: 'header',
        band: bandOf(block.band),
        sloganInOpening: block.sloganInOpening,
        elements: block.elements.map((element) => elementOf(element, 'header')),
      };
    case 'footer':
      return {
        ...base,
        type: 'footer',
        band: bandOf(block.band),
        addressValidityInClosing: block.addressValidityInClosing,
        elements: block.elements.map((element) => elementOf(element, 'footer')),
      };
    case 'offers':
      return {
        ...base,
        type: 'offers',
        panel: { ...block.panel, color: normalizeColor(block.panel.color) },
        style: offersStyleOf(block.style),
        cards: block.cards.map(cardOf),
      };
    case 'character':
      return {
        ...base,
        type: 'character',
        kitId: block.kitId,
        bibleVersion: block.bibleVersion,
        framing: block.framing,
        cut: cutOf(block.cut),
      };
  }
}

/** Só o que sai do padrão fica gravado: a peça no padrão não ganha o campo (o hash das antigas não muda). */
function highlightOf(
  input: SpotComposeDescriptorDto['highlight'],
): Pick<SpotComposeDescriptor, 'highlight'> {
  const highlight: SpotComposeHighlight = {
    ...(input?.offers === false ? { offers: false } : {}),
    ...(input?.logo === true ? { logo: true } : {}),
  };
  return Object.keys(highlight).length ? { highlight } : {};
}

/**
 * Ponto único da normalização (L-24): `null` e ausente viram `null` nos campos "sem valor", cores em maiúsculas,
 * `align` com o padrão do tipo, preço "24,90" e textos aparados. Devolve objetos novos e é idempotente: normalizar o
 * que já saiu daqui dá o mesmo descritor (o reenvio do mesmo corpo). Pressupõe `assertComposeStructure` já passou.
 */
export function normalizeComposeDescriptor(input: SpotComposeDescriptorDto): SpotComposeDescriptor {
  return {
    schemaVersion: SPOT_COMPOSE_SCHEMA_VERSION,
    format: input.format,
    clientId: input.clientId ?? null,
    arrangement: input.arrangement ?? null,
    speech: {
      opening: { text: input.speech.opening.text.trim(), source: input.speech.opening.source },
      closing: { text: input.speech.closing.text.trim(), source: input.speech.closing.source },
    },
    ...highlightOf(input.highlight),
    blocks: input.blocks.map(blockOf),
  };
}
