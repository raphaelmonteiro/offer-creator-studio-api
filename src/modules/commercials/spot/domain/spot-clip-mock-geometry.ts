import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';

/**
 * A geometria do clipe falso (provedor falso, custo zero): o quadro, o fundo e o retângulo que balança no meio dele (o
 * personagem). Pura, para o teste medir o clipe contra o ingest sem ffmpeg.
 */
export interface MockClipGeometry {
  width: number;
  height: number;
  /** Cor do fundo no formato do `color=` do ffmpeg (`0xRRGGBB`). */
  background: string;
  rect: { width: number; height: number };
  /** Esquerda do retângulo no meio da varredura e a amplitude dela: `x = left + amplitude * sin(t * 3)`. */
  left: number;
  amplitude: number;
  /** Topo do retângulo; `0` no cenário `cropped` (encosta no topo e o ingest reprova). */
  top: number;
}

/**
 * O que o clipe do modo "Compor a peça" precisa saber da rodada (change 62, task 1.21): a cor-chave da imagem que o motor
 * recebeu (o fundo do clipe, que o matte tira) e a razão (largura / altura) dessa imagem (o clipe sai na mesma razão, e o
 * ingest não corta nada).
 */
export interface MockClipComposed {
  keyColor: McCutoutKeyColor;
  ratio: number;
}

/** Os modos atuais: o clipe de sempre (320 x 280 cinza, retângulo de 90 x 150 que varre x de 75 a 245), sem mudança. */
const CURRENT = {
  width: 320,
  height: 280,
  background: '0x808080',
  rect: { width: 90, height: 150 },
  left: 115,
  amplitude: 40,
  top: 65,
} as const;

/** O lado maior do clipe do modo novo, em px: o outro sai da razão. */
const COMPOSED_LONG_SIDE = 320;
/** O retângulo do modo novo, em fração do quadro: 30 % x 50 %, no centro, varrendo 10 % da largura para cada lado. */
const RECT_SHARE = { width: 0.3, height: 0.5 };
const SWEEP_SHARE = 0.1;
/** Menor lado do clipe (par): razão extrema não zera o quadro. */
const MIN_SIDE = 16;

const even = (value: number) => Math.max(MIN_SIDE, 2 * Math.round(value / 2));

/**
 * Nos modos atuais, o clipe de sempre. No modo "Compor a peça", um clipe na razão da imagem do motor (sem corte no
 * `conform`), com a cor-chave de fundo (o matte a tira, como num clipe de verdade) e o retângulo longe das quatro bordas
 * (25 % de folga com a varredura, bem acima dos 2 % do ingest), para o personagem do clipe falso passar no enquadramento
 * e na conferência de recorte em qualquer razão que o motor aceite. O `cropped` leva o retângulo ao topo nos dois.
 */
export function mockClipGeometry(args: {
  cropped: boolean;
  composed?: MockClipComposed;
}): MockClipGeometry {
  const { composed } = args;
  if (!composed) return { ...CURRENT, top: args.cropped ? 0 : CURRENT.top };
  const { ratio } = composed;
  const width = even(ratio >= 1 ? COMPOSED_LONG_SIDE : COMPOSED_LONG_SIDE * ratio);
  const height = even(ratio >= 1 ? COMPOSED_LONG_SIDE / ratio : COMPOSED_LONG_SIDE);
  const rect = { width: even(width * RECT_SHARE.width), height: even(height * RECT_SHARE.height) };
  return {
    width,
    height,
    background: composed.keyColor.replace('#', '0x'),
    rect,
    left: Math.round((width - rect.width) / 2),
    amplitude: Math.round(width * SWEEP_SHARE),
    top: args.cropped ? 0 : Math.round((height - rect.height) / 2),
  };
}
