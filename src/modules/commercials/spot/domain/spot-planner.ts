import { planTalkAudioPadding } from '../../domain/mc-talk-engines';
import { parseSpotConfig, spotEngines, SpotConfig } from './spot-engine-config';
import { SpotEngineCapability, SpotEngineKey, SpotTierKey } from './spot-engines';

export type SpotPlanErrorCode =
  | 'SPOT_TIER_UNAVAILABLE'
  | 'SPOT_MODE_UNAVAILABLE_FOR_ENGINE'
  | 'SPOT_DURATION_OUT_OF_RANGE'
  | 'SPOT_TIER_CEILING_EXCEEDED';

/** Recusa do planejador, ANTES de qualquer chamada paga (422; mensagem em pt-BR). */
export class SpotPlanError extends Error {
  readonly status = 422;
  constructor(
    readonly code: SpotPlanErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'SpotPlanError';
  }
}

export interface PlanSpotEngineInput {
  tier: SpotTierKey;
  origin: 'mascot' | 'logo';
  mode: 'over_art' | 'full_frame';
  /** Duração medida do áudio do plano (ms). */
  audioMs: number;
  /** Razão largura/altura da região do personagem, para escolher o aspecto do motor. */
  regionRatio?: number;
  engines?: Record<SpotEngineKey, SpotEngineCapability>;
  config?: SpotConfig;
  /** O spot composto não tem a duração mínima do produto; a do motor continua valendo. */
  noProductMinimum?: boolean;
}

export interface SpotEnginePlan {
  engine: SpotEngineCapability;
  /** Duração do áudio enviado (o H3 completa com silêncio até o mínimo). */
  requestAudioMs: number;
  resolution: string | null;
  aspectRatio: string | null;
  promptPlan: { send: boolean; required: boolean; note?: 'PRESET_NOT_APPLIED' };
  /** US$ dos clipes da rodada (`SPOT_CANDIDATES_PER_ROUND` tomadas). Só admin. */
  estimatedUsd: number;
  etaSeconds: number;
}

/**
 * Tomadas que a rodada envia e que a cotação e o teto contam (constante de produto). A segunda tomada automática, quando a
 * primeira tem alerta, é cobrada à parte (`SpotAutoRetakeService`).
 */
export const SPOT_CANDIDATES_PER_ROUND = 1;

function pickEngine(
  input: PlanSpotEngineInput,
  engines: Record<SpotEngineKey, SpotEngineCapability>,
): SpotEngineCapability {
  if (input.tier === 'premium') {
    if (!engines.omnihuman_v2.enabled) {
      throw new SpotPlanError(
        'SPOT_TIER_UNAVAILABLE',
        'O nível premium não está disponível. Use o econômico.',
        { tier: 'premium' },
      );
    }
    return engines.omnihuman_v2;
  }
  // Com o H3 ligado ele É o motor do logo econômico: sem queda silenciosa para a Hedra.
  if (engines.h3_max.enabled && input.origin === 'logo') return engines.h3_max;
  return engines.hedra_c3;
}

/**
 * Tier e modo contra o registro, ANTES de qualquer leitura ou gasto (criação do spot, 422):
 * premium desligado → `SPOT_TIER_UNAVAILABLE`; `full_frame` sem `fundoPreservado` →
 * `SPOT_MODE_UNAVAILABLE_FOR_ENGINE`. Devolve o motor escolhido.
 */
export function assertTierAndMode(
  input: Pick<PlanSpotEngineInput, 'tier' | 'origin' | 'mode' | 'engines'>,
): SpotEngineCapability {
  const engine = pickEngine(input as PlanSpotEngineInput, input.engines ?? spotEngines());
  if (input.mode === 'full_frame' && !engine.fundoPreservado) {
    throw new SpotPlanError(
      'SPOT_MODE_UNAVAILABLE_FOR_ENGINE',
      'O quadro cheio só está disponível no nível premium. Use "sobre a arte".',
      { mode: input.mode, engine: engine.key },
    );
  }
  return engine;
}

function assertDuration(audioS: number, engine: SpotEngineCapability, config: SpotConfig): void {
  const minS = Math.max(config.audioMinS, engine.minAudioS);
  const maxS = Math.min(config.audioMaxS, engine.maxAudioS);
  if (audioS >= minS && audioS <= maxS) return;
  const short = audioS < minS;
  const limitedBy = short
    ? engine.minAudioS > config.audioMinS
      ? 'engine'
      : 'product'
    : engine.maxAudioS < config.audioMaxS
      ? 'engine'
      : 'product';
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const message = short
    ? `A fala ficou com ${Math.round(audioS)} s e o mínimo é ${minS} s: acrescente uma oferta ou alongue o texto.`
    : limitedBy === 'engine'
      ? `Tire uma oferta ou encurte o texto: este personagem fala até ${maxS} s.`
      : `A fala ficou com ${Math.round(audioS)} s e o máximo é ${maxS} s: tire uma oferta ou encurte o texto.`;
  throw new SpotPlanError('SPOT_DURATION_OUT_OF_RANGE', message, {
    audioS: round(audioS),
    minS,
    maxS,
    limitedBy,
    ...(short ? { missingS: round(minS - audioS) } : { excessS: round(audioS - maxS) }),
    hint: short ? 'lengthen_script' : 'shorten_script',
  });
}

function ratioOf(label: string): number {
  const [w, h] = label.split(':').map(Number);
  return w / h;
}

/** Razão suportada MAIS PRÓXIMA da região (distância em escala logarítmica). */
export function nearestAspectRatio(regionRatio: number, supported: string[]): string {
  let best = supported[0];
  let bestDelta = Infinity;
  for (const label of supported) {
    const delta = Math.abs(Math.log(regionRatio / ratioOf(label)));
    if (delta < bestDelta) {
      best = label;
      bestDelta = delta;
    }
  }
  return best;
}

/** Segundos cobráveis na cotação: `exact` usa o áudio; `ceil_second` arredonda para cima. */
export function quotedSeconds(engine: SpotEngineCapability, requestAudioMs: number): number {
  const s = requestAudioMs / 1000;
  return engine.quoteRounding === 'ceil_second' ? Math.ceil(s) : s;
}

/**
 * Planejador (design 8.3). Ordem: escolha do motor (tier/flags/origem) → modo
 * (`full_frame` exige `fundoPreservado`) → duração (produto ∩ motor) → prompt →
 * cotação do clipe → aspecto. Qualquer recusa lança `SpotPlanError` sem chamada paga;
 * o planejador nunca reduz duração nem ofertas por conta própria.
 */
export function planSpotEngine(input: PlanSpotEngineInput): SpotEnginePlan {
  const engines = input.engines ?? spotEngines();
  const config = input.config ?? parseSpotConfig();
  const engine = assertTierAndMode({ ...input, engines });
  assertDuration(
    input.audioMs / 1000,
    engine,
    input.noProductMinimum ? { ...config, audioMinS: 0 } : config,
  );
  const padding = planTalkAudioPadding(engine.model, input.audioMs);
  const requestAudioMs = padding?.submittedMs ?? input.audioMs;
  const estimatedUsd =
    Math.round(
      engine.usdPerS * quotedSeconds(engine, requestAudioMs) * SPOT_CANDIDATES_PER_ROUND * 1e6,
    ) / 1e6;
  return {
    engine,
    requestAudioMs,
    resolution: engine.resolution,
    aspectRatio:
      engine.aspectRatios && input.regionRatio
        ? nearestAspectRatio(input.regionRatio, engine.aspectRatios)
        : null,
    promptPlan: engine.prompt.supported
      ? { send: true, required: engine.prompt.required }
      : { send: false, required: false, note: 'PRESET_NOT_APPLIED' },
    estimatedUsd,
    etaSeconds: Math.ceil(engine.etaBaseS + engine.etaPerAudioS * (requestAudioMs / 1000)),
  };
}

/**
 * Teto do tier (design 9.4): clipes + inspeção da rodada (TTS/STT fora da conta). Acima:
 * devolve `blocked` (a cotação responde 200 com ele; o confirm lança o mesmo código).
 */
export function checkTierCeiling(args: {
  tier: SpotTierKey;
  clipsUsd: number;
  candidates?: number;
  config?: SpotConfig;
}): { code: 'SPOT_TIER_CEILING_EXCEEDED'; message: string } | null {
  const config = args.config ?? parseSpotConfig();
  const total =
    args.clipsUsd + config.visionUsdPerCall * (args.candidates ?? SPOT_CANDIDATES_PER_ROUND);
  if (total <= config.tierCeilingUsd[args.tier] + 1e-9) return null;
  return {
    code: 'SPOT_TIER_CEILING_EXCEEDED',
    message:
      'Esta produção passa do limite do nível escolhido: tire uma oferta ou encurte o texto.',
  };
}

export function assertTierCeiling(args: Parameters<typeof checkTierCeiling>[0]): void {
  const blocked = checkTierCeiling(args);
  if (blocked) throw new SpotPlanError(blocked.code, blocked.message);
}
