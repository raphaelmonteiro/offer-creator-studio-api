import { estimateSpeechSecondsRaw } from '../../domain/mc-speech-estimate';
import { MC_TALK_GAP_MS } from '../../domain/mc-talk-conform-graph';
import { ceilCredits } from './spot-credits';
import { SpotDocument } from './spot-document';
import { SpotConfig, parseSpotConfig } from './spot-engine-config';
import { SpotRuleError } from './spot-errors';
import { SPOT_GENERATE_ANOTHER_MAX, SPOT_VERSION_COST_ROUNDS } from './spot-limits';
import { usd6 } from './spot-usd';
import {
  checkTierCeiling,
  planSpotEngine,
  SPOT_CANDIDATES_PER_ROUND,
  SpotEnginePlan,
} from './spot-planner';

export const SPOT_OPERATIONS = [
  'produce',
  'generate_another',
  'update_offer',
  'edit_script',
  'set_region',
  'set_preset',
] as const;
export type SpotOperation = (typeof SPOT_OPERATIONS)[number];

/** Operações que refazem fala e clipe (TTS do beat + STT + rodada nova de clipes). */
export const SPEECH_OPERATIONS: readonly SpotOperation[] = ['update_offer', 'edit_script'];

/** Segundos de espera da regravação de um beat + conferência (informativo, na ETA da cotação). */
const SPEECH_ETA_S = 25;
/** Remontagem sem clipe novo (`set_region`). */
const REASSEMBLE_ETA_S = 90;

export interface QuoteBreakdownLine {
  label: 'clip' | 'speech' | 'check';
  credits: number;
}

export interface QuoteEstimate {
  /** Créditos cobrados: `ceilCredits` UMA vez sobre o total em US$ da operação. */
  credits: number;
  /** US$ estimado (só admin; nunca sai na API do usuário). */
  estimatedUsd: number;
  etaSeconds: number;
  breakdown: QuoteBreakdownLine[];
  /** Operação que não pode confirmar (teto do tier): a cotação responde 200 com isto. */
  blocked: { code: string; message: string } | null;
  /** US$ dos clipes da rodada (base do teto por versão); 0 em `set_region`. */
  roundUsd: number;
  engineKey: string | null;
}

export interface RoundCost {
  plan: SpotEnginePlan;
  clipsUsd: number;
  visionUsd: number;
  etaSeconds: number;
}

/** Custo de UMA rodada (os clipes da rodada + inspeção de visão por tomada), com a duração medida/estimada. */
export function roundCost(args: {
  document: Pick<SpotDocument, 'tier' | 'mode' | 'region' | 'art' | 'character'>;
  audioMs: number;
  config?: SpotConfig;
}): RoundCost {
  const { document } = args;
  const config = args.config ?? parseSpotConfig();
  const ratio =
    (document.region.w * document.art.widthPx) / (document.region.h * document.art.heightPx);
  const plan = planSpotEngine({
    tier: document.tier,
    origin: document.character.origin,
    mode: document.mode,
    audioMs: args.audioMs,
    regionRatio: ratio,
    config,
    noProductMinimum: document.art.kind === 'composed',
  });
  return roundCostOfPlan(plan, config);
}

/** O custo de uma rodada a partir do plano do motor (os clipes do plano e a inspeção de visão por tomada). */
export function roundCostOfPlan(plan: SpotEnginePlan, config: SpotConfig): RoundCost {
  return {
    plan,
    clipsUsd: plan.estimatedUsd,
    visionUsd: usd6(config.visionUsdPerCall * SPOT_CANDIDATES_PER_ROUND),
    etaSeconds: plan.etaSeconds,
  };
}

/** TTS do beat (estimado por caracteres). */
export function speechCostUsd(chars: number, config: SpotConfig = parseSpotConfig()): number {
  return usd6((chars * config.ttsUsdPer1kChars) / 1000);
}

/** STT do áudio inteiro (estimado por hora). */
export function sttCostUsd(audioMs: number, config: SpotConfig = parseSpotConfig()): number {
  return usd6((audioMs / 3_600_000) * config.sttUsdPerHour);
}

/**
 * Duração do roteiro depois de trocar o texto de beats (estimativa da cotação, 15 caracteres/s):
 * `total − duração do beat antigo + estimativa do texto novo`; beat que não existia soma o silêncio.
 */
export function estimateScriptMs(args: {
  totalMs: number;
  edits: Array<{ oldDurationMs: number | null; newText: string }>;
}): number {
  let total = args.totalMs;
  for (const edit of args.edits) {
    const added = Math.round(estimateSpeechSecondsRaw(edit.newText) * 1000);
    total += edit.oldDurationMs == null ? added + MC_TALK_GAP_MS : added - edit.oldDurationMs;
  }
  return Math.max(0, total);
}

/** Entrada de `buildQuoteEstimate`: o que cada operação refaz. */
export interface QuoteCostInput {
  operation: SpotOperation;
  tier: SpotDocument['tier'];
  round: RoundCost | null;
  /** Caracteres dos beats regravados (update_offer, edit_script). */
  speechChars: number;
  /** Duração (ms) que o STT confere: o roteiro depois da troca. */
  sttAudioMs: number;
  config?: SpotConfig;
}

/**
 * Cotação em créditos (design 9.2, 9.3 e 11.1): soma do US$ do que a operação refaz e
 * `ceilCredits` UMA vez; o teto do tier olha só clipes + inspeção da rodada (TTS/STT fora).
 * `set_region` só remonta: 0 crédito.
 */
export function buildQuoteEstimate(input: QuoteCostInput): QuoteEstimate {
  const config = input.config ?? parseSpotConfig();
  const round = input.round;
  const speech = SPEECH_OPERATIONS.includes(input.operation)
    ? speechCostUsd(input.speechChars, config)
    : 0;
  const stt = speech > 0 ? sttCostUsd(input.sttAudioMs, config) : 0;
  const clips = round?.clipsUsd ?? 0;
  const vision = round?.visionUsd ?? 0;
  const total = usd6(clips + vision + speech + stt);
  return {
    credits: ceilCredits(total),
    estimatedUsd: total,
    etaSeconds: round ? round.etaSeconds + (speech > 0 ? SPEECH_ETA_S : 0) : REASSEMBLE_ETA_S,
    breakdown: [
      { label: 'clip', credits: ceilCredits(clips) },
      { label: 'speech', credits: ceilCredits(speech) },
      { label: 'check', credits: ceilCredits(vision + stt) },
    ].filter((line) => line.credits > 0) as QuoteBreakdownLine[],
    blocked: round ? checkTierCeiling({ tier: input.tier, clipsUsd: clips, config }) : null,
    roundUsd: clips,
    engineKey: round?.plan.engine.key ?? null,
  };
}

/** P-53: `SPOT_GENERATE_ANOTHER_MAX` "gerar outro" por versão além da rodada 0; o seguinte pede versão nova (422, nada é gasto). */
export function assertGenerateAnotherCap(rounds: number): void {
  if (rounds - 1 < SPOT_GENERATE_ANOTHER_MAX) return;
  throw new SpotRuleError(
    'SPOT_VERSION_CAP_REACHED',
    'Esta versão já teve todas as gravações extras possíveis. É preciso criar uma versão nova (mude o texto ou o estilo); o custo aparece antes de confirmar.',
    { rounds, next: 'set_preset' },
  );
}

/**
 * Rede de segurança em US$ (design 9.4 b): custo já registrado da versão + clipes da rodada nova
 * acima de `teto do tier × SPOT_VERSION_COST_ROUNDS` recusa antes da chamada.
 */
export function assertVersionCostCeiling(args: {
  tier: SpotDocument['tier'];
  spentUsd: number;
  roundUsd: number;
  config?: SpotConfig;
}): void {
  const config = args.config ?? parseSpotConfig();
  const ceiling = config.tierCeilingUsd[args.tier] * SPOT_VERSION_COST_ROUNDS;
  if (args.spentUsd + args.roundUsd <= ceiling + 1e-9) return;
  throw new SpotRuleError(
    'SPOT_VERSION_COST_CEILING',
    'O custo desta versão chegou ao limite. Crie uma versão nova para continuar.',
    { tier: args.tier },
  );
}
