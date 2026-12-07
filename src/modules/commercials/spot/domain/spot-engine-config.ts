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

/** Chaves numéricas do override: nome do campo da capacidade e mínimo aceito (design 8.2). */
const NUMERIC_OVERRIDES: ReadonlyArray<{
  key: Extract<OverrideKey, 'usdPerS' | 'minAudioS' | 'maxAudioS' | 'etaBaseS' | 'etaPerAudioS'>;
  min: number;
}> = [
  { key: 'usdPerS', min: 0 },
  { key: 'minAudioS', min: 0 },
  { key: 'maxAudioS', min: 0 },
  { key: 'etaBaseS', min: 0 },
  { key: 'etaPerAudioS', min: 0 },
];

function applyModel(variable: string, next: SpotEngineCapability, raw: string | undefined): void {
  if (raw === undefined) return;
  if (raw === '') fail(variable, '"model" em branco');
  next.model = raw;
}

function applyQuoteRounding(
  variable: string,
  next: SpotEngineCapability,
  raw: string | undefined,
): void {
  if (raw === undefined) return;
  if (raw !== 'exact' && raw !== 'ceil_second') {
    fail(variable, `"quoteRounding" inválido ("${raw}"): exact | ceil_second`);
  }
  next.quoteRounding = raw;
}

function applyResolution(
  variable: string,
  next: SpotEngineCapability,
  raw: string | undefined,
): void {
  if (raw === undefined) return;
  if (!next.resolutions.includes(raw)) {
    const aceitas = next.resolutions.join(', ') || 'nenhuma: este motor não tem o campo';
    fail(variable, `"resolution" inválida ("${raw}"; aceitas: ${aceitas})`);
  }
  next.resolution = raw;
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
  applyModel(variable, next, pairs.model);
  for (const { key: field, min } of NUMERIC_OVERRIDES) {
    const value = pairs[field];
    if (value !== undefined) next[field] = parseNumber(variable, field, value, min);
  }
  applyQuoteRounding(variable, next, pairs.quoteRounding);
  applyResolution(variable, next, pairs.resolution);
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

const DEFAULT_DOWNLOAD_HOSTS = '*.amazonaws.com,*.cloudfront.net,*.hedra.com,*.fal.media,*.fal.run';

function parseHosts(raw: string | undefined): string[] {
  return (raw?.trim() || DEFAULT_DOWNLOAD_HOSTS)
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

/** `MC_SPOT_INSPECTION`: `on` (padrão) ou `off`; outro valor derruba o boot com mensagem legível. */
function parseInspection(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase() || 'on';
  if (value !== 'on' && value !== 'off') {
    fail('MC_SPOT_INSPECTION', `valor inválido "${value}" (aceitos: on, off)`);
  }
  return value === 'on';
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
  /** Modelo do STT da conferência do falado (`scribe_v2`); id por variável, nunca literal no código. */
  sttModel: string;
  /** Estimativa do STT no ledger (US$ por hora de áudio). */
  sttUsdPerHour: number;
  /** `false` pula a conferência do falado (aviso `SPOKEN_CHECK_SKIPPED`; só dev). */
  sttEnabled: boolean;
  /** `GET /balance` da Hedra antes de cada submit. */
  balancePrecheck: boolean;
  /** Allowlist do download do clipe (`*.dominio` ou host exato; só https). */
  downloadHosts: string[];
  /** Limiar do alinhamento da janela do clipe (10.6 passo 3); abaixo, ajuste uniforme "cobrir" + aviso. */
  alignMinScore: number;
  /** `MC_SPOT_INSPECTION=off` desliga a inspeção de visão por tomada (a tela mostra "não conferido"). */
  inspectionEnabled: boolean;
  /** `MC_SPOT_COMPOSED_ENABLED`: liga o modo "Compor a peça" do spot; padrão desligado. */
  composedEnabled: boolean;
  /** `MC_SPOT_COMPOSED_CARDS_MAX`: limite de cards da peça composta (inteiro ≥ 1; padrão 12). */
  composedCardsMax: number;
  /** `MC_SPOT_BACKGROUND_MAX_PER_PIECE`: limite de fundos gerados por peça composta (inteiro ≥ 1; padrão 15). */
  backgroundMaxPerPiece: number;
  /** `MC_SPOT_BACKGROUND_PROVIDER`: `mock` (padrão; sem custo) ou `scene` (segue o provedor do Template Pro). */
  backgroundProvider: SpotBackgroundProviderKind;
  /** `MC_SPOT_BACKGROUND_ESTIMATE_USD`: US$ estimados por fundo gerado por IA (número ≥ 0; padrão 0,13). */
  backgroundEstimateUsd: number;
}

export const SPOT_BACKGROUND_PROVIDERS = ['mock', 'scene'] as const;
export type SpotBackgroundProviderKind = (typeof SPOT_BACKGROUND_PROVIDERS)[number];

/** `MC_SPOT_BACKGROUND_PROVIDER`: `mock` (padrão e valor ausente) ou `scene`; outro valor derruba o boot citando os aceitos. */
export function parseBackgroundProvider(env: Env): SpotBackgroundProviderKind {
  const variable = 'MC_SPOT_BACKGROUND_PROVIDER';
  const raw = env[variable]?.trim();
  if (!raw) return 'mock';
  const found = SPOT_BACKGROUND_PROVIDERS.find((kind) => kind === raw.toLowerCase());
  if (!found)
    fail(variable, `valor inválido ("${raw}"; aceitos: ${SPOT_BACKGROUND_PROVIDERS.join(', ')})`);
  return found;
}

/** `MC_SPOT_BACKGROUND_ESTIMATE_USD`: número ≥ 0; `abc`, `-1` e infinito derrubam o boot com o nome da variável. */
function parseBackgroundEstimate(env: Env): number {
  const variable = 'MC_SPOT_BACKGROUND_ESTIMATE_USD';
  const raw = env[variable];
  return raw?.trim() ? parseNumber(variable, 'valor', raw, 0) : DEFAULT_BACKGROUND_ESTIMATE_USD;
}

/** Origem do 0,13: o comentário de `TEMPLATE_SCENE_IMAGE_QUALITY` em `.env.example` (qualidade high, tamanho nativo). */
const DEFAULT_BACKGROUND_ESTIMATE_USD = 0.13;

/** Inteiro ≥ `min`: `1.5`, `abc` e vazio derrubam o boot com o nome da variável. */
function parseInteger(env: Env, variable: string, fallback: number, min: number): number {
  const raw = env[variable];
  if (!raw?.trim()) return fallback;
  const value = parseNumber(variable, 'valor', raw, min);
  if (!Number.isInteger(value))
    fail(variable, `valor inválido ("${raw}"): esperado inteiro ≥ ${min}`);
  return value;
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
    sttModel: env.MC_SPOT_STT_MODEL?.trim() || 'scribe_v2',
    sttUsdPerHour: num('MC_SPOT_STT_USD_PER_HOUR', 0.4),
    sttEnabled: parseFlag(env, 'MC_SPOT_STT_ENABLED', true),
    balancePrecheck: parseFlag(env, 'MC_SPOT_HEDRA_BALANCE_PRECHECK', true),
    downloadHosts: parseHosts(env.MC_SPOT_ENGINE_DOWNLOAD_HOSTS),
    alignMinScore: Math.min(1, num('MC_SPOT_ALIGN_MIN_SCORE', 0.6)),
    inspectionEnabled: parseInspection(env.MC_SPOT_INSPECTION),
    composedEnabled: parseFlag(env, 'MC_SPOT_COMPOSED_ENABLED', false),
    composedCardsMax: parseInteger(env, 'MC_SPOT_COMPOSED_CARDS_MAX', 12, 1),
    backgroundMaxPerPiece: parseInteger(env, 'MC_SPOT_BACKGROUND_MAX_PER_PIECE', 15, 1),
    backgroundProvider: parseBackgroundProvider(env),
    backgroundEstimateUsd: parseBackgroundEstimate(env),
  };
}

/** Valida tudo no boot (API e worker): configuração mal escrita nunca chega à produção do spot. */
export function assertSpotEnv(env: Env = process.env): void {
  spotEngines(env);
  parseSpotConfig(env);
}
