import {
  defaultSpotEngines,
  SPOT_ENGINE_ENV,
  SpotEngineCapability,
  SpotEngineKey,
} from './spot-engines';

type Env = NodeJS.ProcessEnv;

const OVERRIDE_KEYS = [
  'model',
  'usdPerS',
  'resolution',
  'minAudioS',
  'maxAudioS',
  'quoteRounding',
  'etaBaseS',
  'etaPerAudioS',
] as const;
type OverrideKey = (typeof OVERRIDE_KEYS)[number];

function fail(variable: string, message: string): never {
  throw new Error(`${variable}: ${message}`);
}

function parseNumber(variable: string, key: string, raw: string, min: number): number {
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(value) || value < min) {
    fail(variable, `"${key}" inválido ("${raw}"): esperado número ≥ ${min}`);
  }
  return value;
}

function parsePairs(variable: string, raw: string): Partial<Record<OverrideKey, string>> {
  const pairs: Partial<Record<OverrideKey, string>> = {};
  for (const part of raw
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const at = part.indexOf('=');
    const key = (at < 0 ? part : part.slice(0, at)).trim();
    if (at < 0 || !(OVERRIDE_KEYS as readonly string[]).includes(key)) {
      fail(variable, `chave desconhecida "${key}" (aceitas: ${OVERRIDE_KEYS.join(', ')})`);
    }
    pairs[key as OverrideKey] = part.slice(at + 1).trim();
  }
  return pairs;
}

/**
 * Aplica o override `chave=valor;...` de um motor (design 8.2). Estrito: chave
 * desconhecida, `model` em branco, tarifa negativa/NaN, `maxAudioS <= minAudioS` ou
 * `resolution` fora de `resolutions` lançam `Error` legível (nunca um padrão em silêncio).
 */
export function parseSpotEngine(
  key: SpotEngineKey,
  base: SpotEngineCapability,
  env: Env = process.env,
): SpotEngineCapability {
  const variable = SPOT_ENGINE_ENV[key];
  const raw = env[variable];
  if (raw == null || raw.trim() === '') return base;
  const pairs = parsePairs(variable, raw);
  const next = { ...base };
  if (pairs.model !== undefined) {
    if (pairs.model === '') fail(variable, '"model" em branco');
    next.model = pairs.model;
  }
  if (pairs.usdPerS !== undefined)
    next.usdPerS = parseNumber(variable, 'usdPerS', pairs.usdPerS, 0);
  if (pairs.minAudioS !== undefined)
    next.minAudioS = parseNumber(variable, 'minAudioS', pairs.minAudioS, 0);
  if (pairs.maxAudioS !== undefined)
    next.maxAudioS = parseNumber(variable, 'maxAudioS', pairs.maxAudioS, 0);
  if (pairs.etaBaseS !== undefined)
    next.etaBaseS = parseNumber(variable, 'etaBaseS', pairs.etaBaseS, 0);
  if (pairs.etaPerAudioS !== undefined) {
    next.etaPerAudioS = parseNumber(variable, 'etaPerAudioS', pairs.etaPerAudioS, 0);
  }
  if (pairs.quoteRounding !== undefined) {
    if (pairs.quoteRounding !== 'exact' && pairs.quoteRounding !== 'ceil_second') {
      fail(variable, `"quoteRounding" inválido ("${pairs.quoteRounding}"): exact | ceil_second`);
    }
    next.quoteRounding = pairs.quoteRounding;
  }
  if (pairs.resolution !== undefined) {
    if (!next.resolutions.includes(pairs.resolution)) {
      const aceitas = next.resolutions.join(', ') || 'nenhuma: este motor não tem o campo';
      fail(variable, `"resolution" inválida ("${pairs.resolution}"; aceitas: ${aceitas})`);
    }
    next.resolution = pairs.resolution;
  }
  if (next.maxAudioS <= next.minAudioS) {
    fail(
      variable,
      `maxAudioS (${next.maxAudioS}) deve ser maior que minAudioS (${next.minAudioS})`,
    );
  }
  return next;
}

function parseFlag(env: Env, variable: string, fallback: boolean): boolean {
  const raw = env[variable]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return fail(variable, `valor inválido ("${raw}"): true | false`);
}

/** Registro efetivo: padrões + flags (`MC_SPOT_PREMIUM_ENABLED`, `MC_SPOT_ENGINE_H3_ENABLED`) + overrides. */
export function spotEngines(env: Env = process.env): Record<SpotEngineKey, SpotEngineCapability> {
  const defaults = defaultSpotEngines();
  defaults.omnihuman_v2.enabled = parseFlag(env, 'MC_SPOT_PREMIUM_ENABLED', false);
  defaults.h3_max.enabled = parseFlag(env, 'MC_SPOT_ENGINE_H3_ENABLED', false);
  return {
    hedra_c3: parseSpotEngine('hedra_c3', defaults.hedra_c3, env),
    omnihuman_v2: parseSpotEngine('omnihuman_v2', defaults.omnihuman_v2, env),
    h3_max: parseSpotEngine('h3_max', defaults.h3_max, env),
  };
}

/** Faixa e tetos do produto (design 9.4 e 14). */
export interface SpotConfig {
  audioMinS: number;
  audioMaxS: number;
  offersMax: number;
  tierCeilingUsd: { economico: number; premium: number };
  quoteTtlS: number;
  visionUsdPerCall: number;
  /** Estimativa do TTS no ledger (US$ por 1000 caracteres); a ElevenLabs não devolve US$ por chamada. */
  ttsUsdPer1kChars: number;
}

/** Lê e valida as variáveis do `spot`; valor inválido derruba o boot com mensagem legível. */
export function parseSpotConfig(env: Env = process.env): SpotConfig {
  const num = (variable: string, fallback: number, min = 0): number =>
    env[variable]?.trim() ? parseNumber(variable, 'valor', env[variable] as string, min) : fallback;
  const audioMinS = num('MC_SPOT_AUDIO_MIN_S', 15, 0.5);
  const audioMaxS = num('MC_SPOT_AUDIO_MAX_S', 30, 0.5);
  if (audioMaxS <= audioMinS) {
    fail(
      'MC_SPOT_AUDIO_MAX_S',
      `(${audioMaxS}) deve ser maior que MC_SPOT_AUDIO_MIN_S (${audioMinS})`,
    );
  }
  return {
    audioMinS,
    audioMaxS,
    offersMax: Math.floor(num('MC_SPOT_OFFERS_MAX', 6, 1)),
    tierCeilingUsd: {
      economico: num('MC_SPOT_TIER_CEILING_ECONOMICO_USD', 3),
      premium: num('MC_SPOT_TIER_CEILING_PREMIUM_USD', 7),
    },
    quoteTtlS: Math.floor(num('MC_SPOT_QUOTE_TTL_S', 1800, 1)),
    visionUsdPerCall: num('MC_SPOT_VISION_USD_PER_CALL', 0.003),
    ttsUsdPer1kChars: num('MC_SPOT_TTS_USD_PER_1K_CHARS', 0.08),
  };
}

/** Valida tudo no boot (API e worker): configuração mal escrita nunca chega à produção do spot. */
export function assertSpotEnv(env: Env = process.env): void {
  spotEngines(env);
  parseSpotConfig(env);
}
