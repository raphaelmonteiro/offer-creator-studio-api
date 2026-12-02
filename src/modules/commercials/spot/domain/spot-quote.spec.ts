import { SpotRuleError } from './spot-errors';
import {
  assertGenerateAnotherCap,
  assertVersionCostCeiling,
  buildQuoteEstimate,
  estimateScriptMs,
  roundCost,
  speechCostUsd,
  sttCostUsd,
} from './spot-quote';

const document = (over: Record<string, unknown> = {}) =>
  ({
    tier: 'economico',
    mode: 'over_art',
    region: { x: 0, y: 0.66, w: 0.45, h: 0.34 },
    art: { widthPx: 1080, heightPx: 1350 },
    character: { origin: 'mascot' },
    ...over,
  }) as never;

describe('cotação do spot (créditos)', () => {
  it('econômico 18,181 s: clipes N=2 + visão = US$ 1,8241 → 19 créditos (arredonda para cima, sem margem)', () => {
    const round = roundCost({ document: document(), audioMs: 18_181 });
    expect(round.clipsUsd).toBeCloseTo(1.8181, 6);
    const quote = buildQuoteEstimate({
      operation: 'produce',
      tier: 'economico',
      round,
      speechChars: 0,
      sttAudioMs: 18_181,
    });
    expect(quote.credits).toBe(19);
    expect(quote.blocked).toBeNull();
    expect(quote.etaSeconds).toBeGreaterThan(0);
    expect(quote.engineKey).toBe('hedra_c3');
  });

  it('27,324 s no econômico = 28 créditos; premium (flag ligada) 18,181 s = 40', () => {
    const econ = buildQuoteEstimate({
      operation: 'produce',
      tier: 'economico',
      round: roundCost({ document: document(), audioMs: 27_324 }),
      speechChars: 0,
      sttAudioMs: 27_324,
    });
    expect(econ.credits).toBe(28);
    const prev = process.env.MC_SPOT_PREMIUM_ENABLED;
    process.env.MC_SPOT_PREMIUM_ENABLED = 'true';
    try {
      const premium = buildQuoteEstimate({
        operation: 'produce',
        tier: 'premium',
        round: roundCost({ document: document({ tier: 'premium' }), audioMs: 18_181 }),
        speechChars: 0,
        sttAudioMs: 18_181,
      });
      expect(premium.credits).toBe(40);
    } finally {
      if (prev === undefined) delete process.env.MC_SPOT_PREMIUM_ENABLED;
      else process.env.MC_SPOT_PREMIUM_ENABLED = prev;
    }
  });

  it('duração fora da faixa (34 s) é recusa do planejador, antes de qualquer cálculo de custo', () => {
    expect(() => roundCost({ document: document(), audioMs: 34_000 })).toThrow(
      expect.objectContaining({ code: 'SPOT_DURATION_OUT_OF_RANGE' }),
    );
    expect(() => roundCost({ document: document(), audioMs: 9_000 })).toThrow(
      expect.objectContaining({ code: 'SPOT_DURATION_OUT_OF_RANGE' }),
    );
  });

  it('teto do tier não é erro: a estimativa vem com `blocked` e os créditos continuam visíveis', () => {
    const round = roundCost({ document: document(), audioMs: 30_000 });
    const quote = buildQuoteEstimate({
      operation: 'produce',
      tier: 'economico',
      round: { ...round, clipsUsd: 3.5 },
      speechChars: 0,
      sttAudioMs: 30_000,
    });
    expect(quote.blocked).toMatchObject({ code: 'SPOT_TIER_CEILING_EXCEEDED' });
    expect(quote.credits).toBeGreaterThan(0);
  });

  it('update_offer cobra TTS do beat + STT + o clipe NOVO (nunca 1 crédito)', () => {
    const round = roundCost({ document: document(), audioMs: 20_000 });
    const quote = buildQuoteEstimate({
      operation: 'update_offer',
      tier: 'economico',
      round,
      speechChars: 60,
      sttAudioMs: 20_000,
    });
    expect(quote.credits).toBeGreaterThanOrEqual(19);
    expect(quote.breakdown.map((l) => l.label)).toEqual(['clip', 'speech', 'check']);
    expect(quote.estimatedUsd).toBeCloseTo(
      round.clipsUsd + round.visionUsd + speechCostUsd(60) + sttCostUsd(20_000),
      6,
    );
  });

  it('set_region só remonta: 0 crédito e sem rodada', () => {
    const quote = buildQuoteEstimate({
      operation: 'set_region',
      tier: 'economico',
      round: null,
      speechChars: 0,
      sttAudioMs: 20_000,
    });
    expect(quote).toMatchObject({ credits: 0, blocked: null, roundUsd: 0, engineKey: null });
  });
});

describe('estimateScriptMs', () => {
  it('troca o beat: total − duração antiga + estimativa do texto novo (15 caracteres/s)', () => {
    const text = 'x'.repeat(30); // 2 s
    expect(
      estimateScriptMs({ totalMs: 20_000, edits: [{ oldDurationMs: 3000, newText: text }] }),
    ).toBe(19_000);
  });

  it('beat que não existia soma o texto e o silêncio de 200 ms', () => {
    const text = 'x'.repeat(15); // 1 s
    expect(
      estimateScriptMs({ totalMs: 20_000, edits: [{ oldDurationMs: null, newText: text }] }),
    ).toBe(21_200);
  });
});

describe('tetos por versão', () => {
  const thrown = (fn: () => void): SpotRuleError => {
    try {
      fn();
    } catch (err) {
      return err as SpotRuleError;
    }
    throw new Error('não lançou');
  };

  it('1ª execução + 2 "gerar outro" cabem; o 3º é SPOT_VERSION_CAP_REACHED com pt-BR', () => {
    expect(() => assertGenerateAnotherCap(1)).not.toThrow();
    expect(() => assertGenerateAnotherCap(2)).not.toThrow();
    const err = thrown(() => assertGenerateAnotherCap(3));
    expect(err.code).toBe('SPOT_VERSION_CAP_REACHED');
    expect(err.message).toContain('versão nova');
    expect(err.details).toMatchObject({ rounds: 3 });
  });

  it('rede de segurança em US$: gasto + rodada acima de tier × 3 recusa', () => {
    expect(() =>
      assertVersionCostCeiling({ tier: 'economico', spentUsd: 7, roundUsd: 2 }),
    ).not.toThrow();
    expect(
      thrown(() => assertVersionCostCeiling({ tier: 'economico', spentUsd: 7.5, roundUsd: 2 }))
        .code,
    ).toBe('SPOT_VERSION_COST_CEILING');
  });
});
