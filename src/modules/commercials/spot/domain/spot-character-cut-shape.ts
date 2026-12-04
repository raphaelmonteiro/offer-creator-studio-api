import type { SpotComposeCharacterBlockDto } from '../dto/spot-compose-character-block.dto';
import { SPOT_CHARACTER_CUT_MAX } from './spot-character-figure';
import { composeInvalid } from './spot-compose-errors';

const CUT_LABEL = { bust: 'O busto', half_body: 'O meio corpo' } as const;

/** Busto e meio corpo: `cut.ratio` obrigatório e até 0,95, e a linha só encosta em borda de cima ou de baixo. */
function assertCutFraming(
  block: SpotComposeCharacterBlockDto & { framing: keyof typeof CUT_LABEL },
  path: string,
): void {
  const at = `${path}.cut.ratio`;
  const ratio = block.cut.ratio ?? null;
  if (ratio === null) {
    composeInvalid(at, `${CUT_LABEL[block.framing]} precisa da linha do corte: cut.ratio.`);
  }
  if (ratio > SPOT_CHARACTER_CUT_MAX) {
    composeInvalid(at, `A linha do corte vai até ${SPOT_CHARACTER_CUT_MAX} da altura da figura.`);
  }
  const edge = block.cut.touches?.edge;
  if (edge === 'left' || edge === 'right') {
    composeInvalid(
      `${path}.cut.touches.edge`,
      'A linha do corte só encosta em borda de cima ou de baixo.',
    );
  }
}

/**
 * A forma do `cut` por enquadramento (400 `SPOT_COMPOSE_DOCUMENT_INVALID`, change 61, D-1 e D-2), que o DTO não vê por
 * depender do `framing`: busto e meio corpo têm `cut.ratio` (até 0,95) e encostam só em bordas horizontais; os outros dois
 * enquadramentos não têm `ratio`. O `touches` do inteiro e do cortado na borda é gravado pela tela e lido pela geometria
 * (o servidor não confere a forma dele por enquadramento).
 */
export function assertCharacterCutShape(block: SpotComposeCharacterBlockDto, path: string): void {
  if (block.framing === 'bust' || block.framing === 'half_body') {
    return assertCutFraming({ ...block, framing: block.framing }, path);
  }
  if ((block.cut.ratio ?? null) !== null) {
    composeInvalid(
      `${path}.cut.ratio`,
      'Só o busto e o meio corpo têm linha do corte: cut.ratio fica nulo.',
    );
  }
}
