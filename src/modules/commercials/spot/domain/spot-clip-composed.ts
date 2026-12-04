import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';

/**
 * O que o ingest do modo "Compor a peça" precisa saber da rodada (change 61, D-17): presente só nesse modo (a 62 o
 * preenche ao montar o `ClipContext`); ausente nos modos atuais, que seguem sem matte e sem conferência de recorte.
 */
export interface SpotClipComposed {
  /** A cor de fundo da imagem que o motor recebeu (`ModelFacingResult.keyColor`): o clipe volta com ela e o matte a tira. */
  keyColor: McCutoutKeyColor;
}
