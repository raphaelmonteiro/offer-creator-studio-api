import { composedOpenEdges } from './spot-clip-composed';
import { FractionBoxLike, judgeFraming } from './spot-framing';

const ALL_OFF = { left: false, right: false, top: false, bottom: false };
const judge = (bbox: FractionBoxLike, openEdges?: Array<'top' | 'bottom' | 'left' | 'right'>) =>
  judgeFraming({ bbox, edgesOnFrame: ALL_OFF, score: 0.9, lowScore: false, openEdges });

/** Busto com os ombros na base do clipe: a caixa do movimento vai do meio ao fundo. */
const SHOULDERS_AT_BOTTOM: FractionBoxLike = { x: 0.3, y: 0.3, w: 0.4, h: 0.7 };
/** Busto cortado em cima: a caixa do movimento sobe até o topo. */
const CUT_AT_TOP: FractionBoxLike = { x: 0.3, y: 0, w: 0.4, h: 0.7 };

describe('judgeFraming com openEdges (borda do corte, modo "Compor a peça")', () => {
  it('busto com ombros na base: com a borda de baixo aberta, não recebe CROPPED_EDGE', () => {
    expect(judge(SHOULDERS_AT_BOTTOM, ['bottom'])).toEqual({
      ok: true,
      bbox: SHOULDERS_AT_BOTTOM,
      score: 0.9,
    });
  });

  it('o mesmo movimento sem o parâmetro continua reprovando a base (resultado de hoje)', () => {
    expect(judge(SHOULDERS_AT_BOTTOM)).toMatchObject({
      ok: false,
      reason: 'CROPPED_EDGE',
      edges: ['bottom'],
    });
    expect(judge(SHOULDERS_AT_BOTTOM, [])).toEqual(judge(SHOULDERS_AT_BOTTOM));
  });

  it('busto cortado em cima: a borda de cima não está aberta e recebe CROPPED_EDGE', () => {
    expect(judge(CUT_AT_TOP, ['bottom'])).toMatchObject({
      ok: false,
      reason: 'CROPPED_EDGE',
      edges: ['top'],
    });
  });

  it('com a base aberta, só a borda que continua conferida entra em edges', () => {
    const both: FractionBoxLike = { x: 0.3, y: 0, w: 0.4, h: 1 };
    expect(judge(both, ['bottom'])).toMatchObject({ edges: ['top'] });
  });

  it('a borda aberta não esconde o aviso de alinhamento', () => {
    expect(
      judgeFraming({
        bbox: SHOULDERS_AT_BOTTOM,
        edgesOnFrame: ALL_OFF,
        score: 0.2,
        lowScore: true,
        openEdges: ['bottom'],
      }),
    ).toMatchObject({ ok: true, reason: 'LOW_ALIGN_SCORE' });
  });
});

describe('composedOpenEdges', () => {
  it('busto e meio corpo saem pela borda de baixo', () => {
    expect(composedOpenEdges({ framing: 'bust' })).toEqual(['bottom']);
    expect(composedOpenEdges({ framing: 'half_body' })).toEqual(['bottom']);
  });

  it('inteiro, cortado na borda e o modo atual (sem composed): nenhuma borda aberta', () => {
    expect(composedOpenEdges({ framing: 'full' })).toEqual([]);
    expect(composedOpenEdges({ framing: 'edge_cut' })).toEqual([]);
    expect(composedOpenEdges(undefined)).toEqual([]);
  });
});
