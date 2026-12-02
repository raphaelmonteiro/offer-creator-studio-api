import { candidateView, CandidateRow, spokenNotes } from './spot-candidate-view';

const row = (over: Partial<CandidateRow> = {}): CandidateRow => ({
  id: 'c1',
  round: 0,
  idx: 0,
  status: 'ready',
  assetId: 'a',
  measured: { durationMs: 18_000 },
  framing: null,
  inspection: null,
  vetoes: [],
  chosen: false,
  failure: null,
  engineKey: 'hedra_c3',
  ...over,
});

describe('candidateView', () => {
  it('pronto sem vetos: escolhível, com URL e duração; sem id de asset', () => {
    const view = candidateView(row(), '/uploads/clip.mp4', [], true);
    expect(view).toMatchObject({
      clipUrl: '/uploads/clip.mp4',
      durationMs: 18_000,
      selectable: true,
      framing: { ok: true, message: null },
      engineNotes: [],
    });
    expect(JSON.stringify(view)).not.toContain('assetId');
  });

  it('veto, falha ou enquadramento reprovado tiram a tomada da escolha', () => {
    expect(candidateView(row({ vetoes: ['invented_text'] }), 'u', [], true).selectable).toBe(false);
    expect(candidateView(row({ status: 'failed' }), 'u', [], true).selectable).toBe(false);
    const cropped = candidateView(row({ framing: { ok: false } }), 'u', [], true);
    expect(cropped.selectable).toBe(false);
    expect(cropped.framing.message).toContain('cortado');
    const warned = candidateView(
      row({ framing: { ok: true, reason: 'LOW_ALIGN_SCORE', message: 'Confira a emenda.' } }),
      'u',
      [],
      true,
    );
    expect(warned.framing).toEqual({ ok: true, message: 'Confira a emenda.' });
    expect(warned.selectable).toBe(true);
  });

  it('avisos do STT entram como notas pt-BR e a visão ainda não feita aparece como "não conferido"', () => {
    const notes = spokenNotes([
      { code: 'SPOKEN_PRICE_MISMATCH', message: 'Na fala, o preço de Arroz saiu diferente.' },
      { code: 'SPOT_DURATION_OUT_OF_RANGE', message: 'x' },
    ]);
    expect(notes).toEqual(['Na fala, o preço de Arroz saiu diferente.']);
    const view = candidateView(row(), 'u', notes, true);
    expect(view.inspection.status).toBe('unavailable');
    expect(view.inspection.notes).toEqual([
      'Não foi possível conferir automaticamente.',
      'Na fala, o preço de Arroz saiu diferente.',
    ]);
  });

  it('motor sem prompt avisa PRESET_NOT_APPLIED; falha vem do catálogo', () => {
    expect(candidateView(row(), 'u', [], false).engineNotes).toEqual(['PRESET_NOT_APPLIED']);
    const failed = candidateView(
      row({
        status: 'failed',
        failure: { code: 'quota', message: 'm', action: 'tentar_mais_tarde' },
      }),
      null,
      [],
      true,
    );
    expect(failed.failure).toEqual({ code: 'quota', message: 'm', action: 'tentar_mais_tarde' });
    expect(failed.clipUrl).toBeNull();
  });
});
