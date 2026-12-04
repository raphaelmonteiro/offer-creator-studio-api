import { withCutoutVerdict } from './spot-clip-cutout-veto';
import { assertChoosable } from './spot-review';
import type { FramingResult } from './spot-framing';

const BBOX = { x: 0.3, y: 0.2, w: 0.3, h: 0.6 };
const OK: FramingResult = { ok: true, bbox: BBOX, score: 0.9 };
const FAILED = { passed: false, reasons: ['background_not_key', 'key_residue'] };

describe('withCutoutVerdict (veto do resto de fundo no modo novo)', () => {
  it('recorte que passou: o enquadramento fica como está', () => {
    expect(withCutoutVerdict(OK, { passed: true, reasons: [] })).toBe(OK);
  });

  it('recorte reprovado: framing.ok vira false com CUTOUT_LEFTOVER, os motivos e a mesma caixa e nota', () => {
    const result = withCutoutVerdict(OK, FAILED);
    expect(result).toEqual({
      ok: false,
      reason: 'CUTOUT_LEFTOVER',
      message:
        'O fundo do personagem não saiu limpo do vídeo (resto de fundo ou halo em volta). Escolha a outra gravação ou peça outra.',
      cutoutReasons: ['background_not_key', 'key_residue'],
      bbox: BBOX,
      score: 0.9,
    });
    expect(OK).toEqual({ ok: true, bbox: BBOX, score: 0.9 });
  });

  it('escolher a tomada vetada pelo recorte é 422 SPOT_CLIP_CROPPED com a mensagem do resto de fundo e o motivo', () => {
    const vetoed = {
      id: 'c',
      status: 'ready',
      vetoes: [] as string[],
      framing: { ...withCutoutVerdict(OK, FAILED) },
    };
    expect(() => assertChoosable(vetoed)).toThrow(
      expect.objectContaining({
        code: 'SPOT_CLIP_CROPPED',
        message:
          'O fundo do personagem não saiu limpo do vídeo (resto de fundo ou halo em volta). Escolha a outra gravação ou peça outra.',
        details: { reason: 'CUTOUT_LEFTOVER' },
      }),
    );
  });

  it('o aviso de alinhamento (que não reprova) dá lugar ao veto', () => {
    const lowScore: FramingResult = { ...OK, reason: 'LOW_ALIGN_SCORE', message: 'alinhar' };
    expect(withCutoutVerdict(lowScore, FAILED)).toMatchObject({
      ok: false,
      reason: 'CUTOUT_LEFTOVER',
    });
  });

  it('tomada já reprovada pelo enquadramento continua com o motivo dela', () => {
    const cropped: FramingResult = {
      ok: false,
      reason: 'CROPPED_EDGE',
      message: 'cortado',
      edges: ['top'],
      bbox: BBOX,
      score: 0.9,
    };
    expect(withCutoutVerdict(cropped, FAILED)).toBe(cropped);
  });
});
