import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';
import { isCutFraming } from './spot-character-fit';
import type { SpotComposeFraming } from './spot-compose-descriptor';
import type { FrameEdge } from './spot-framing';

/**
 * O que o ingest do modo "Compor a peça" precisa saber da rodada (change 61, D-17 e D-20): presente só nesse modo (a 62
 * o preenche ao montar o `ClipContext`); ausente nos modos atuais, que seguem sem matte e sem conferência de recorte.
 */
export interface SpotClipComposed {
  /** A cor de fundo da imagem que o motor recebeu (`ModelFacingResult.keyColor`): o clipe volta com ela e o matte a tira. */
  keyColor: McCutoutKeyColor;
  /** O enquadramento do personagem no bloco: decide a borda do corte (`composedOpenEdges`). */
  framing: SpotComposeFraming;
}

/**
 * Bordas do clipe que a conferência de enquadramento deixa livres no modo novo: no busto e no meio corpo a figura sai
 * pela borda de baixo (a linha do corte), como sai pela borda do quadro. Inteiro e cortado na borda: nenhuma.
 */
export function composedOpenEdges(
  composed: Pick<SpotClipComposed, 'framing'> | undefined,
): FrameEdge[] {
  return composed && isCutFraming(composed.framing) ? ['bottom'] : [];
}
