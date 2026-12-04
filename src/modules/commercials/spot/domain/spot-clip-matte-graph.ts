import { buildCutoutKeyChain } from '../../domain/mc-cutout-graph';
import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';

/**
 * O matte do clipe no modo "Compor a peça" (change 61, D-17): o clipe volta da Hedra com a cor-chave de fundo e passa
 * pela mesma cadeia dos formatos antigos (`buildCutoutKeyChain`: chave, despill, erosão e suavização), virando vídeo
 * WebM VP9 com canal alfa (`yuva420p`) e o áudio em Opus. A conferência de `mc-cutout-quality` mede o clipe de entrada
 * pela mesma cadeia, então o que é medido é o que é salvo.
 */

/** Extensão e tipo do arquivo do clipe com alfa (o do modo atual é `mp4`, `video/mp4`). */
export const SPOT_MATTE_CLIP = { extension: 'webm', mimeType: 'video/webm' } as const;

/** Argumentos do ffmpeg que gravam `output` (WebM com alfa) a partir do clipe conformado `input` sobre `keyColor`. */
export function buildSpotMatteArgs(args: {
  input: string;
  output: string;
  keyColor: McCutoutKeyColor;
}): string[] {
  const graph = `${buildCutoutKeyChain('0:v', args.keyColor, 's', 'keyed')};[keyed]format=yuva420p[v]`;
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    args.input,
    '-filter_complex',
    graph,
    '-map',
    '[v]',
    '-map',
    '0:a?',
    '-c:v',
    'libvpx-vp9',
    '-pix_fmt',
    'yuva420p',
    '-auto-alt-ref',
    '0',
    '-b:v',
    '0',
    '-crf',
    '30',
    '-row-mt',
    '1',
    '-c:a',
    'libopus',
    '-b:a',
    '96k',
    args.output,
  ];
}
