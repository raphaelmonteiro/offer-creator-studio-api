import {
  assertChoosable,
  countVetoed,
  isCandidateSelectable,
  normalizeVetoes,
  reviewStatusFor,
} from './spot-review';

const row = (over: Partial<Parameters<typeof isCandidateSelectable>[0]> = {}) => ({
  id: 'c',
  status: 'ready',
  vetoes: [] as string[],
  framing: { ok: true } as Record<string, unknown> | null,
  ...over,
});

describe('spot-review', () => {
  it('escolhível exige pronta, sem veto e com enquadramento aprovado', () => {
    expect(isCandidateSelectable(row())).toBe(true);
    expect(isCandidateSelectable(row({ framing: null }))).toBe(true);
    expect(isCandidateSelectable(row({ status: 'failed' }))).toBe(false);
    expect(isCandidateSelectable(row({ vetoes: ['invented_text'] }))).toBe(false);
    expect(isCandidateSelectable(row({ framing: { ok: false } }))).toBe(false);
  });

  it('o conjunto de vetos é normalizado (sem repetição, ordem canônica) e `[]` limpa', () => {
    expect(normalizeVetoes(['invented_face', 'invented_text', 'invented_face'])).toEqual([
      'invented_text',
      'invented_face',
    ]);
    expect(normalizeVetoes([])).toEqual([]);
  });

  it('as duas vetadas = rejected; limpar um veto devolve in_review; tomada de rodada anterior conta', () => {
    const vetoed = row({ vetoes: ['wrong_spoken_price'] });
    expect(reviewStatusFor([vetoed, row({ id: 'd', vetoes: ['invented_face'] })])).toBe('rejected');
    expect(reviewStatusFor([vetoed, row({ id: 'd' })])).toBe('in_review');
    expect(reviewStatusFor([row({ status: 'failed' }), row({ framing: { ok: false } })])).toBe(
      'rejected',
    );
  });

  it('veto conta tomadas vetadas (recontado, nunca incrementado)', () => {
    expect(countVetoed([{ vetoes: [] }, { vetoes: ['invented_text'] }])).toBe(1);
  });

  it('choose recusa não pronta, vetada e cortada, com o código do contrato', () => {
    expect(() => assertChoosable(row({ status: 'generating' }))).toThrow(
      expect.objectContaining({ code: 'SPOT_CANDIDATE_NOT_READY' }),
    );
    expect(() => assertChoosable(row({ vetoes: ['invented_text'] }))).toThrow(
      expect.objectContaining({ code: 'SPOT_CANDIDATE_VETOED' }),
    );
    expect(() => assertChoosable(row({ framing: { ok: false, reason: 'CROPPED_EDGE' } }))).toThrow(
      expect.objectContaining({ code: 'SPOT_CLIP_CROPPED', details: { reason: 'CROPPED_EDGE' } }),
    );
    expect(() => assertChoosable(row())).not.toThrow();
  });
});
