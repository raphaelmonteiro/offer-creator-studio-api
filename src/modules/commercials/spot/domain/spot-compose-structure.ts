import type {
  SpotComposeBlockDto,
  SpotComposeDescriptorDto,
} from '../dto/spot-compose-descriptor.dto';
import type { SpotComposeElementDto } from '../dto/spot-compose-element.dto';
import type { SpotComposeCardDto } from '../dto/spot-compose-card.dto';
import type { SpotComposeOffersBlockDto } from '../dto/spot-compose-offers-block.dto';
import type { SpotComposeCharacterBlockDto } from '../dto/spot-compose-character-block.dto';
import type { SpotComposeBackgroundBlockDto } from '../dto/spot-compose-background-block.dto';
import { SPOT_COMPOSE_ALIGNS, SpotComposeElementKind } from './spot-compose-descriptor';
import { assertCharacterCutShape } from './spot-character-cut-shape';
import { assertClientCardSnapshot } from './spot-compose-client-card-snapshot';
import { composeInvalid } from './spot-compose-errors';
import {
  SPOT_COMPOSE_FRAME_TOLERANCE,
  SPOT_COMPOSE_FREE_TEXTS_MAX,
  SPOT_COMPOSE_IMAGES_MAX,
  SPOT_COMPOSE_TEXT_MAX,
} from './spot-compose-limits';

/**
 * Estrutura do descritor (400 `SPOT_COMPOSE_DOCUMENT_INVALID`, com `details.path`): o que o DTO não vê porque depende
 * de mais de um campo. Roda sobre o corpo como chegou, antes de `normalizeComposeDescriptor`, porque o `align` nulo só
 * aparece aqui (depois da normalização ele já tem o padrão do tipo).
 */

/** Quantos elementos de cada tipo o topo e o rodapé aceitam (o logo e o slogan só no topo). */
const ELEMENTS_ALLOWED: Record<
  'header' | 'footer',
  Partial<Record<SpotComposeElementKind, number>>
> = {
  header: {
    logo: 1,
    slogan: 1,
    text: SPOT_COMPOSE_FREE_TEXTS_MAX,
    image: SPOT_COMPOSE_IMAGES_MAX,
  },
  footer: {
    address: 1,
    phone: 1,
    validity: 1,
    text: SPOT_COMPOSE_FREE_TEXTS_MAX,
    image: SPOT_COMPOSE_IMAGES_MAX,
  },
};

const BLOCK_LABEL = { header: 'O cabeçalho', footer: 'O rodapé' } as const;

const TEXT_KINDS_MAX: Record<Exclude<SpotComposeElementKind, 'logo' | 'image'>, number> = {
  slogan: SPOT_COMPOSE_TEXT_MAX.slogan,
  text: SPOT_COMPOSE_TEXT_MAX.text,
  address: SPOT_COMPOSE_TEXT_MAX.address,
  phone: SPOT_COMPOSE_TEXT_MAX.phone,
  validity: SPOT_COMPOSE_TEXT_MAX.validity,
};

export function assertComposeStructure(descriptor: SpotComposeDescriptorDto): void {
  const { blocks } = descriptor;
  assertBlockTypes(blocks);
  assertUniqueIds(blocks);
  assertZOrder(blocks);
  blocks.forEach((block, index) => assertBlock(block, `blocks[${index}]`, blocks));
}

function assertBlockTypes(blocks: SpotComposeBlockDto[]): void {
  const seen = new Set<string>();
  blocks.forEach((block, index) => {
    if (seen.has(block.type)) {
      const what =
        block.type === 'background'
          ? 'dois blocos de fundo'
          : `dois blocos do tipo "${block.type}"`;
      composeInvalid(`blocks[${index}].type`, `O descritor tem ${what}.`);
    }
    seen.add(block.type);
  });
  if (!seen.has('background')) composeInvalid('blocks', 'O descritor não tem o bloco de fundo.');
}

function assertUniqueIds(blocks: SpotComposeBlockDto[]): void {
  const seen = new Set<string>();
  const take = (id: string, path: string): void => {
    if (seen.has(id)) composeInvalid(`${path}.id`, `O descritor repete o id "${id}".`);
    seen.add(id);
  };
  blocks.forEach((block, b) => {
    take(block.id, `blocks[${b}]`);
    if ('elements' in block)
      block.elements.forEach((el, e) => take(el.id, `blocks[${b}].elements[${e}]`));
    if ('cards' in block)
      block.cards.forEach((card, c) => take(card.id, `blocks[${b}].cards[${c}]`));
  });
}

function assertZOrder(blocks: SpotComposeBlockDto[]): void {
  const seen = new Set<number>();
  blocks.forEach((block, index) => {
    if (seen.has(block.z))
      composeInvalid(`blocks[${index}].z`, `O descritor repete o z ${block.z}.`);
    seen.add(block.z);
  });
  const low = Math.min(...blocks.map((block) => block.z));
  const index = blocks.findIndex((block) => block.type === 'background');
  if (blocks[index].z !== low) {
    composeInvalid(
      `blocks[${index}].z`,
      'O fundo tem de ficar embaixo dos outros blocos (o menor z).',
    );
  }
}

function assertBlock(
  block: SpotComposeBlockDto,
  path: string,
  blocks: SpotComposeBlockDto[],
): void {
  if (block.type === 'background') assertBackground(block, path);
  if (block.type === 'header' || block.type === 'footer') assertElements(block, path);
  if (block.type === 'offers') assertOffers(block, path);
  if (block.type === 'character') assertCharacterCutShape(block, path);
  if (block.type === 'character') assertTouches(block, path, blocks);
}

function assertBackground(block: SpotComposeBackgroundBlockDto, path: string): void {
  const { x, y, w, h } = block.rect;
  const t = SPOT_COMPOSE_FRAME_TOLERANCE;
  if (Math.abs(x) > t || Math.abs(y) > t || Math.abs(w - 1) > t || Math.abs(h - 1) > t) {
    composeInvalid(`${path}.rect`, 'O fundo cobre a peça inteira: x e y valem 0, e w e h valem 1.');
  }
  if (!block.visible) composeInvalid(`${path}.visible`, 'O fundo não pode ficar escondido.');
  if (block.fill.kind === 'ai' && !block.ai.generatedIds.includes(block.fill.imageId)) {
    composeInvalid(
      `${path}.fill.imageId`,
      'O fundo gerado escolhido não está entre os fundos da peça.',
    );
  }
}

function assertElements(
  block: Extract<SpotComposeBlockDto, { elements: SpotComposeElementDto[] }>,
  path: string,
): void {
  const allowed = ELEMENTS_ALLOWED[block.type];
  const counts = new Map<SpotComposeElementKind, number>();
  block.elements.forEach((element, index) => {
    const at = `${path}.elements[${index}]`;
    const count = (counts.get(element.kind) ?? 0) + 1;
    counts.set(element.kind, count);
    const max = allowed[element.kind] ?? 0;
    if (count > max) {
      const why = max === 0 ? 'não tem elemento' : 'tem elementos demais';
      composeInvalid(`${at}.kind`, `${BLOCK_LABEL[block.type]} ${why} do tipo "${element.kind}".`);
    }
    assertElement(element, at);
  });
}

/** O logo e a imagem: nada de texto; a imagem importada precisa dizer qual é. */
function assertPictureElement(element: SpotComposeElementDto, path: string): void {
  const what = element.kind === 'logo' ? 'O logo' : 'A imagem';
  for (const field of ['text', 'color', 'size', 'align'] as const) {
    if (element[field] !== undefined) {
      composeInvalid(`${path}.${field}`, `${what} não tem texto, cor, tamanho nem alinhamento.`);
    }
  }
  if (element.kind === 'image' && element.imageId === undefined) {
    composeInvalid(`${path}.imageId`, 'A imagem precisa dizer qual foto da galeria usa.');
  }
}

function assertElement(element: SpotComposeElementDto, path: string): void {
  if (element.kind === 'logo' || element.kind === 'image') {
    assertPictureElement(element, path);
    return;
  }
  for (const field of ['text', 'color', 'size'] as const) {
    if (element[field] === undefined) {
      composeInvalid(
        `${path}.${field}`,
        `O elemento "${element.kind}" precisa de texto, cor e tamanho.`,
      );
    }
  }
  if (hasControlChar(element.text)) {
    composeInvalid(`${path}.text`, 'O texto não pode ter quebra de linha.');
  }
  const max = TEXT_KINDS_MAX[element.kind];
  if (element.text.length > max) {
    composeInvalid(`${path}.text`, `O texto do tipo "${element.kind}" vai até ${max} caracteres.`);
  }
  if (
    element.align !== undefined &&
    !(SPOT_COMPOSE_ALIGNS as readonly unknown[]).includes(element.align)
  ) {
    composeInvalid(
      `${path}.align`,
      'O alinhamento vale left, center ou right, ou fica de fora para usar o padrão.',
    );
  }
}

/** Texto de uma linha só (requisito "Textos de uma linha só" da 59): quebra de linha, tabulação e qualquer outro controle (U+0000 a U+001F e U+007F). */
function hasControlChar(text: string): boolean {
  return [...text].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);
}

function assertOffers(block: SpotComposeOffersBlockDto, path: string): void {
  assertSpokenOrder(block.cards, path);
  assertClientCardSnapshot(block.style.clientCard, `${path}.style.clientCard`);
}

/** `spokenOrder` vai de 1 a n, sem repetir nem pular (os `null` ficam de fora da conta). */
function assertSpokenOrder(cards: SpotComposeCardDto[], path: string): void {
  const taken = new Set<number>();
  cards.forEach((card, index) => {
    if (card.spokenOrder == null) return;
    if (taken.has(card.spokenOrder)) {
      composeInvalid(
        `${path}.cards[${index}].spokenOrder`,
        `A ordem de fala ${card.spokenOrder} se repete.`,
      );
    }
    taken.add(card.spokenOrder);
  });
  const sorted = [...taken].sort((a, b) => a - b);
  const broken = sorted.findIndex((value, position) => value !== position + 1);
  if (broken < 0) return;
  const index = cards.findIndex((card) => card.spokenOrder === sorted[broken]);
  composeInvalid(
    `${path}.cards[${index}].spokenOrder`,
    `A ordem de fala pula o ${broken + 1}: vai de 1 a n, sem buraco.`,
  );
}

function assertTouches(
  block: SpotComposeCharacterBlockDto,
  path: string,
  blocks: SpotComposeBlockDto[],
): void {
  const touches = block.cut.touches;
  if (!touches) return;
  const at = `${path}.cut.touches.blockId`;
  if (touches.kind === 'piece_edge') {
    if (touches.blockId !== undefined)
      composeInvalid(at, 'O corte na borda da peça não aponta para um bloco.');
    return;
  }
  const target = blocks.find((other) => other.id === touches.blockId);
  if (!target || target.id === block.id) {
    composeInvalid(at, 'O corte aponta para um bloco que não existe nesta peça.');
  }
}
