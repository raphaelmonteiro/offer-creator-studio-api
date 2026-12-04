import { SpotRuleError } from './spot-errors';
import { characterCutoutFailed } from './spot-character-cutout-failed';
import { SPOT_CHARACTER_OPAQUE_ALPHA } from './spot-character-figure';
import { cutSpanOf, isCutFraming } from './spot-character-fit';
import {
  isCutoutContextReady,
  SpotCharacterCutoutReadyContext,
  SpotCharacterRuleContext,
} from './spot-character-rule-context';
import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeCoverageRegions } from './spot-compose-coverage';
import type {
  SpotComposeCharacterBlock,
  SpotComposeDescriptor,
  SpotComposeRect,
} from './spot-compose-descriptor';
import type { SpotBox, SpotCoverageRegion } from './spot-document';
import { coveringMessage, SPOT_CHARACTER_MIN_MARGIN } from './spot-region-guard';

/**
 * A silhueta do personagem sobre os alvos da peça (change 61, D-11; pura): cobre quando algum pixel da figura
 * (alfa > 16, dentro do quadro) cai num alvo aumentado em `SPOT_CHARACTER_MIN_MARGIN` da peça de cada lado. Os alvos são
 * os da cobertura derivada da 56 (`composeCoverageRegions`: preço, nome e foto dos cards, logo e textos do topo e do
 * rodapé, só de bloco e elemento visíveis), dos blocos com `z` menor que o do personagem. A tela repete a mesma conta.
 */

/** Um elemento coberto: o bloco dono, o elemento (`<cardId>:price`, o id do logo ou do texto) e o texto da pendência. */
export interface CharacterCover {
  blockId: string;
  elementId: string;
  kind: SpotCoverageRegion['kind'];
  message: string;
}

/** Preço, nome, foto, logo e texto: a ordem em que o primeiro elemento coberto dá a mensagem. */
const KIND_ORDER: ReadonlyArray<SpotCoverageRegion['kind']> = [
  'price',
  'name',
  'photo',
  'logo',
  'text',
];

interface CoverOwner {
  blockId: string;
  /** Depois de "o preço": " da oferta 3", " do topo" ou " do rodapé". */
  where: string;
}

/** O dono de cada card e de cada elemento de um bloco visível que fica atrás do personagem, pelo id do card ou do elemento. */
function ownersBehind(descriptor: SpotComposeDescriptor, z: number): Map<string, CoverOwner> {
  const owners = new Map<string, CoverOwner>();
  for (const block of descriptor.blocks) {
    if (!block.visible || block.z >= z) continue;
    if (block.type === 'offers') {
      block.cards.forEach((card, index) =>
        owners.set(card.id, { blockId: block.id, where: ` da oferta ${index + 1}` }),
      );
    }
    if (block.type === 'header' || block.type === 'footer') {
      const where = block.type === 'header' ? ' do topo' : ' do rodapé';
      for (const element of block.elements) owners.set(element.id, { blockId: block.id, where });
    }
  }
  return owners;
}

/** O alvo aumentado pela folga de cada lado (fração da peça). */
function grown(box: SpotBox): SpotBox {
  const margin = SPOT_CHARACTER_MIN_MARGIN;
  return { x: box.x - margin, y: box.y - margin, w: box.w + 2 * margin, h: box.h + 2 * margin };
}

/** Onde a figura aparece no retângulo do bloco: as frações da largura (`left` a `right`) e da altura (`shown`) da figura. */
interface FigureWindow {
  left: number;
  right: number;
  shown: number;
}

function figureWindowOf(
  figure: SpotCharacterCutoutReadyContext,
  character: SpotComposeCharacterBlock,
): FigureWindow {
  const ratio = isCutFraming(character.framing) ? character.cut.ratio : null;
  const [left, right] = (ratio !== null && cutSpanOf(figure.bands, ratio)) || [0, 1];
  return { left, right, shown: ratio ?? 1 };
}

/** Algum pixel opaco da figura nos pixels `[x0, x1] × [y0, y1]` dela (inclusive). */
function hasOpaquePixel(
  figure: SpotCharacterCutoutReadyContext,
  [x0, x1]: [number, number],
  [y0, y1]: [number, number],
): boolean {
  for (let y = Math.max(0, y0); y <= Math.min(figure.height - 1, y1); y += 1) {
    for (let x = Math.max(0, x0); x <= Math.min(figure.width - 1, x1); x += 1) {
      if (figure.alpha(x, y) > SPOT_CHARACTER_OPAQUE_ALPHA) return true;
    }
  }
  return false;
}

/** Os pixels cujo centro cai entre as frações `from` e `to` de uma figura de `size` pixels. */
const pixelsBetween = (from: number, to: number, size: number): [number, number] => [
  Math.ceil(from * size - 0.5),
  Math.floor(to * size - 0.5),
];

/** A silhueta tem pixel opaco em `target` (já aumentado), dentro do quadro e do retângulo do personagem. */
function silhouetteIn(
  figure: SpotCharacterCutoutReadyContext,
  character: SpotComposeCharacterBlock,
  target: SpotBox,
): boolean {
  const rect: SpotComposeRect = character.rect;
  const view = figureWindowOf(figure, character);
  const x0 = Math.max(0, target.x, rect.x);
  const x1 = Math.min(1, target.x + target.w, rect.x + rect.w);
  const y0 = Math.max(0, target.y, rect.y);
  const y1 = Math.min(1, target.y + target.h, rect.y + rect.h);
  if (x1 <= x0 || y1 <= y0) return false;
  const across = (x: number) => view.left + ((x - rect.x) / rect.w) * (view.right - view.left);
  const down = (y: number) => ((y - rect.y) / rect.h) * view.shown;
  return hasOpaquePixel(
    figure,
    pixelsBetween(across(x0), across(x1), figure.width),
    pixelsBetween(down(y0), down(y1), figure.height),
  );
}

/**
 * Os elementos que a silhueta cobre, na ordem preço, nome, foto, logo, texto (dentro de cada tipo, a do descritor).
 * Vazio sem personagem (`null`), com o personagem escondido ou com o recorte em falha (a pendência do recorte cuida).
 */
export function characterCoversOf(
  descriptor: SpotComposeDescriptor,
  character: SpotCharacterRuleContext | null | undefined,
): CharacterCover[] {
  const [block] = composeBlocksOf(descriptor, 'character');
  if (!character || !block?.visible || !isCutoutContextReady(character.cutout)) return [];
  const figure = character.cutout;
  const owners = ownersBehind(descriptor, block.z);
  const covers: CharacterCover[] = [];
  for (const region of composeCoverageRegions(descriptor)) {
    const owner = owners.get(region.id.split(':')[0]);
    if (!owner || !silhouetteIn(figure, block, grown(region.box))) continue;
    covers.push({
      blockId: owner.blockId,
      elementId: region.id,
      kind: region.kind,
      message: coveringMessage(region.kind, owner.where),
    });
  }
  return covers.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

/**
 * A conferência da criação e do fluxo do spot composto (a 62 a chama no lugar da guarda da janela): recorte em falha é
 * 422 `SPOT_CHARACTER_CUTOUT_FAILED`, e elemento coberto, 422 `SPOT_REGION_INVALID` com a mensagem do primeiro e todos em
 * `details.blocks`. Sem personagem (`null`) ou com ele escondido não lança: as pendências e as referências da 56 cuidam.
 */
export function assertCharacterUncovered(
  descriptor: SpotComposeDescriptor,
  character: SpotCharacterRuleContext | null | undefined,
): void {
  const [block] = composeBlocksOf(descriptor, 'character');
  if (!character || !block?.visible) return;
  if (!isCutoutContextReady(character.cutout)) throw characterCutoutFailed(character.cutout.reason);
  const covers = characterCoversOf(descriptor, character);
  if (covers.length === 0) return;
  throw new SpotRuleError('SPOT_REGION_INVALID', covers[0].message, {
    reason: 'CHARACTER_COVERS',
    blocks: covers.map(({ blockId, elementId, kind }) => ({ blockId, elementId, kind })),
  });
}
