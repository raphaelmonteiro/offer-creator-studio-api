import { composeBlockRects } from '../domain/spot-compose-block-rects';
import { composeBlocksAboveCharacter } from '../domain/spot-compose-blocks-above';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor, SpotComposeRect } from '../domain/spot-compose-descriptor';
import { SpotRuleError } from '../domain/spot-errors';
import {
  drawnOutside,
  firstFreePixel,
  hasTransparency,
  pixelMatchesColor,
  rectsMask,
  SPOT_COMPOSED_ART_SLACK_PX,
} from './spot-composed-art-pixels';
import { readComposedPng } from './spot-composed-art-png';
import type { RawImage } from '../../services/mc-body-tile-image';

/** Os arquivos que a captura mandou: o plano de trás e, quando há bloco na frente do personagem, o da frente. */
export interface SpotComposedArtFiles {
  art: Buffer;
  foreground: Buffer | null;
}

const mismatch = (message: string): never => {
  throw new SpotRuleError('SPOT_COMPOSE_ART_MISMATCH', message);
};

function assertFrontPresence(front: Buffer | null, hasAbove: boolean): void {
  if (hasAbove && !front) mismatch('Falta o plano da frente: há blocos na frente do personagem.');
  if (!hasAbove && front) {
    mismatch('A peça não tem blocos na frente do personagem; envie só a arte.');
  }
}

function assertFrontInsideBlocks(front: RawImage, aboveRects: SpotComposeRect[]): void {
  const inside = rectsMask(aboveRects, front.width, front.height, SPOT_COMPOSED_ART_SLACK_PX);
  if (drawnOutside(front, inside)) {
    mismatch('O plano da frente tem desenho fora dos blocos que ficam na frente do personagem.');
  }
}

/** Com fundo sólido visível, um ponto que nenhum bloco visível cobre tem de ter a cor do descritor. Sem ponto livre, não há o que conferir. */
function assertSolidBackground(back: RawImage, descriptor: SpotComposeDescriptor): void {
  const [background] = composeBlocksOf(descriptor, 'background');
  if (!background?.visible || background.fill.kind !== 'solid') return;
  const covered = descriptor.blocks.filter((block) => block.visible).flatMap(composeBlockRects);
  const free = firstFreePixel(
    rectsMask(covered, back.width, back.height, SPOT_COMPOSED_ART_SLACK_PX),
    back.width,
  );
  if (free && !pixelMatchesColor(back, free, background.fill.color)) {
    mismatch('A arte não confere com o fundo da peça. Atualize a página e tente de novo.');
  }
}

/**
 * Confere os arquivos da arte contra o descritor antes de gravar (D-13, D-14; a rota de criação e a da arte recapturada
 * chamam): a forma de cada arquivo (400 `SPOT_COMPOSE_ART_INVALID`: tamanho, PNG, dimensões do formato) e, depois,
 * a coerência com a peça (422 `SPOT_COMPOSE_ART_MISMATCH`): plano de trás opaco, plano da frente presente se e só se
 * há bloco visível acima do personagem, desenho dele só dentro desses blocos e a cor do fundo sólido num ponto livre.
 */
export async function checkComposedArt(
  descriptor: SpotComposeDescriptor,
  files: SpotComposedArtFiles,
): Promise<void> {
  const back = await readComposedPng(files.art, descriptor.format);
  const front = files.foreground
    ? await readComposedPng(files.foreground, descriptor.format)
    : null;
  if (hasTransparency(back)) mismatch('A arte de trás não pode ter partes transparentes.');
  const above = composeBlocksAboveCharacter(descriptor);
  assertFrontPresence(files.foreground, above.length > 0);
  if (front) assertFrontInsideBlocks(front, above.flatMap(composeBlockRects));
  assertSolidBackground(back, descriptor);
}
