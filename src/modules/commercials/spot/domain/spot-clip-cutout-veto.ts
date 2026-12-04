import type { FramingResult } from './spot-framing';

/** O que a conferência de recorte (`mc-cutout-quality`) disse do clipe: passou ou os motivos da reprovação. */
export interface CutoutVerdict {
  passed: boolean;
  reasons: string[];
}

/**
 * O veto do resto de fundo (change 61, D-17 e D-20): no modo novo, o clipe cujo recorte não passou na conferência de
 * 8 quadros (resto do fundo, halo, fundo instável) vira `framing.ok: false` com o motivo `CUTOUT_LEFTOVER`, e a tomada
 * não pode ser escolhida. Uma tomada já reprovada pelo enquadramento (`CROPPED_EDGE`) fica como está, e o aviso de
 * alinhamento (`LOW_ALIGN_SCORE`, que não reprova) dá lugar ao veto.
 */
export function withCutoutVerdict(framing: FramingResult, verdict: CutoutVerdict): FramingResult {
  if (verdict.passed || !framing.ok) return framing;
  return {
    ...framing,
    ok: false,
    reason: 'CUTOUT_LEFTOVER',
    message:
      'O fundo do personagem não saiu limpo do vídeo (resto de fundo ou halo em volta). Escolha a outra gravação ou peça outra.',
    cutoutReasons: verdict.reasons,
  };
}
