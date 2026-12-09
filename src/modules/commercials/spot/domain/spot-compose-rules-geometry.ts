import { SpotRuleError } from './spot-errors';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeDocumentRule } from './spot-compose-rule-context';
import type { SpotComposeRect } from './spot-compose-descriptor';
import { SPOT_COMPOSE_FRAME_TOLERANCE } from './spot-compose-limits';

/** Folga só para a conta de ponto flutuante dos mínimos (`0,2` contra `20 / 100`). */
const MIN_EPSILON = 1e-9;

/** Logo visível ou não: a largura mínima (em % da largura da peça) mantém o logo legível (422). */
export const logoSizeRule: SpotComposeDocumentRule = (descriptor, { config }) => {
  const min = config.logoMinWidthPct;
  for (const block of composeBlocksOf(descriptor, 'header')) {
    for (const element of block.elements) {
      if (element.kind !== 'logo' || element.rect.w * 100 >= min - MIN_EPSILON) continue;
      throw new SpotRuleError(
        'SPOT_COMPOSE_LOGO_TOO_SMALL',
        `O menor tamanho é ${min}% da largura, para o logo continuar legível.`,
        { blockId: block.id, elementId: element.id, minPct: min },
      );
    }
  }
};

/** O mínimo do personagem (422): o texto vale também para meio corpo, busto e cortado na borda (change 61). */
export const CHARACTER_TOO_SMALL_MESSAGE =
  'Este é o menor tamanho permitido: menor que isso, a boca não fica legível na fala.';

/** Personagem inteiro (`full`): a altura mínima (em % da altura da peça) deixa a boca legível na fala (422). */
export const characterSizeRule: SpotComposeDocumentRule = (descriptor, { config }) => {
  const min = config.characterMinHeightPct;
  for (const block of composeBlocksOf(descriptor, 'character')) {
    if (block.framing !== 'full' || block.rect.h * 100 >= min - MIN_EPSILON) continue;
    throw new SpotRuleError('SPOT_COMPOSE_CHARACTER_TOO_SMALL', CHARACTER_TOO_SMALL_MESSAGE, {
      blockId: block.id,
      minPct: min,
    });
  }
};

export function insideFrame({ x, y, w, h }: SpotComposeRect): boolean {
  const t = SPOT_COMPOSE_FRAME_TOLERANCE;
  return x >= -t && y >= -t && x + w <= 1 + t && y + h <= 1 + t;
}

/** O personagem, o logo e a imagem importada podem passar da borda, mas precisam ter parte dentro do quadro. */
function touchesFrame({ x, y, w, h }: SpotComposeRect): boolean {
  return x < 1 && y < 1 && x + w > 0 && y + h > 0;
}

function outOfFrame(blockId: string, elementId: string | null): SpotRuleError {
  return new SpotRuleError(
    'SPOT_COMPOSE_OUT_OF_FRAME',
    elementId === null
      ? 'O personagem ficou todo fora da peça: traga-o para dentro.'
      : 'Este elemento passa da borda da peça: traga-o para dentro.',
    { blockId, elementId },
  );
}

/** O logo e a imagem têm borda transparente: basta uma parte dentro; texto e card ficam inteiros no quadro. */
function partInFrame(part: { rect: SpotComposeRect; kind?: string }): boolean {
  const free = part.kind === 'logo' || part.kind === 'image';
  return free ? touchesFrame(part.rect) : insideFrame(part.rect);
}

/** Textos do topo e do rodapé e cards não saem do quadro (tolerância de 0,001); o card entra como `elementId`. */
export const frameRule: SpotComposeDocumentRule = (descriptor) => {
  for (const block of descriptor.blocks) {
    const parts =
      block.type === 'header' || block.type === 'footer'
        ? block.elements
        : block.type === 'offers'
          ? block.cards
          : [];
    for (const part of parts) {
      if (!partInFrame(part)) throw outOfFrame(block.id, part.id);
    }
    if (block.type === 'character' && !touchesFrame(block.rect)) throw outOfFrame(block.id, null);
  }
};
