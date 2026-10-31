/**
 * Registro de capacidade dos motores do `spot` (design 8.1). Dado puro, sem Nest:
 * o planejador (`spot-planner.ts`) lê daqui ANTES de qualquer chamada paga e campo que
 * o motor não tem NÃO é enviado. Capacidades estruturais (`prompt`, `seed`,
 * `fundoPreservado`, `provider`) mudam por código + teste, nunca por variável.
 * Kling nunca é motor do `spot`; Fabric fora.
 */
export type SpotEngineKey = 'hedra_c3' | 'omnihuman_v2' | 'h3_max';
export type SpotTierKey = 'economico' | 'premium';

export interface SpotEngineCapability {
  key: SpotEngineKey;
  provider: 'hedra' | 'fal';
  /** Modelo enviado: hedra-character-3 | fal-ai/bytedance/omnihuman/v2 | minimax/h3-max/lip-sync/image-to-video. */
  model: string;
  tiers: SpotTierKey[];
  /** Capacidade do motor; a faixa do produto (15–30 s) é aplicada por cima. */
  minAudioS: number;
  maxAudioS: number;
  prompt: { supported: boolean; required: boolean };
  seed: { supported: boolean };
  resolutions: string[];
  /** null = o motor não tem o campo (não é enviado). */
  resolution: string | null;
  /** null = o motor escolhe pela imagem. */
  aspectRatios: string[] | null;
  /** Tarifa de lista, US$ por segundo de áudio. */
  usdPerS: number;
  /** Como a COTAÇÃO arredonda os segundos. */
  quoteRounding: 'exact' | 'ceil_second';
  /** Habilita `mode = 'full_frame'`. */
  fundoPreservado: boolean;
  onlyForOrigin?: 'logo';
  /** Latência estimada: etaBaseS + etaPerAudioS × áudio. */
  etaBaseS: number;
  etaPerAudioS: number;
  /** Flag de ambiente (Hedra: sempre ligada). */
  enabled: boolean;
}

export const SPOT_ENGINE_ENV: Readonly<Record<SpotEngineKey, string>> = {
  hedra_c3: 'MC_SPOT_ENGINE_ECONOMICO',
  omnihuman_v2: 'MC_SPOT_ENGINE_PREMIUM',
  h3_max: 'MC_SPOT_ENGINE_H3',
};

/** Hedra C3 720p: padrão do produto (esquema e preço: bake-off esquemas.md 2.1 e 2.3). */
const HEDRA_C3: SpotEngineCapability = {
  key: 'hedra_c3',
  provider: 'hedra',
  model: 'hedra-character-3',
  tiers: ['economico'],
  minAudioS: 0.5,
  maxAudioS: 600,
  prompt: { supported: true, required: true },
  seed: { supported: false },
  resolutions: ['540p', '720p', '1080p'],
  resolution: '720p',
  aspectRatios: ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'],
  usdPerS: 0.05,
  quoteRounding: 'exact',
  fundoPreservado: false,
  etaBaseS: 60,
  etaPerAudioS: 3,
  enabled: true,
};

/**
 * OmniHuman 2.0 no fal: premium, desligado por padrão. D4 (aceita): o esquema lido não
 * tem campo de resolução, então `resolutions = []` e `resolution = null` (nada é enviado).
 */
const OMNIHUMAN_V2: SpotEngineCapability = {
  key: 'omnihuman_v2',
  provider: 'fal',
  model: 'fal-ai/bytedance/omnihuman/v2',
  tiers: ['premium'],
  minAudioS: 4,
  maxAudioS: 300,
  prompt: { supported: true, required: false },
  seed: { supported: false },
  resolutions: [],
  resolution: null,
  aspectRatios: null,
  usdPerS: 0.105,
  quoteRounding: 'ceil_second',
  fundoPreservado: true,
  etaBaseS: 60,
  etaPerAudioS: 14,
  enabled: false,
};

/** H3 Max: alternativa do logo-smiley econômico (≤ 15 s), sem prompt, desligado por padrão. */
const H3_MAX: SpotEngineCapability = {
  key: 'h3_max',
  provider: 'fal',
  model: 'minimax/h3-max/lip-sync/image-to-video',
  tiers: ['economico'],
  minAudioS: 5,
  maxAudioS: 15,
  prompt: { supported: false, required: false },
  seed: { supported: true },
  resolutions: ['480p', '768p', '1080p', '2K'],
  resolution: '768p',
  aspectRatios: null,
  usdPerS: 0.08,
  quoteRounding: 'exact',
  fundoPreservado: false,
  onlyForOrigin: 'logo',
  etaBaseS: 45,
  etaPerAudioS: 3,
  enabled: false,
};

/** Cópia dos padrões (o chamador pode sobrescrever campos sem tocar nas constantes). */
export function defaultSpotEngines(): Record<SpotEngineKey, SpotEngineCapability> {
  return {
    hedra_c3: structuredClone(HEDRA_C3),
    omnihuman_v2: structuredClone(OMNIHUMAN_V2),
    h3_max: structuredClone(H3_MAX),
  };
}
