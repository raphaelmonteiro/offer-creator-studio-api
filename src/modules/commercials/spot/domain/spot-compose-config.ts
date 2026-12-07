import { isSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { SPOT_PRESETS } from './spot-document';
import { parseSpotConfig, SpotConfig, spotEngines } from './spot-engine-config';
import type { SpotEngineCapability, SpotEngineKey } from './spot-engines';
import {
  SpotComposedConfigView,
  SpotConfigView,
  spotComposedConfigView,
  spotTiersView,
} from './spot-config-view';

/**
 * Configuração que as regras do modo "Compor a peça" leem: os limites do `spot.composed` mais o que as pendências e a
 * estimativa do vídeo pedem (duração da fala, teto de US$ por qualidade, qualidades e gestos). O teto de US$ fica só aqui,
 * no servidor: a resposta de `GET config` não o traz; o único US$ do bloco `spot.composed` é `aiBackgroundUnitUsd` (D-23).
 */
export interface SpotComposedConfig extends SpotComposedConfigView {
  durationS: { min: number; max: number };
  tierCeilingUsd: { economico: number; premium: number };
  tiers: SpotConfigView['tiers'];
  presets: readonly string[];
  /** As tarifas e os limites de hoje (visão, TTS, STT, teto): a conta do `video` das respostas (change 62) lê daqui. */
  engineConfig: SpotConfig;
  /** O registro dos motores (tarifa e arredondamento por qualidade): o mesmo que a cotação de hoje lê do ambiente. */
  engines: Record<SpotEngineKey, SpotEngineCapability>;
}

/**
 * A configuração do modo para uma rota que já passou pelo `SpotComposedEnabledGuard` (que recusa sem o token `spot`):
 * chegar aqui sem ela é erro de montagem das rotas, não resposta ao operador.
 */
export function requireSpotComposedConfig(
  env: NodeJS.ProcessEnv = process.env,
): SpotComposedConfig {
  const config = spotComposedConfig(env);
  if (!config)
    throw new Error('Rota do modo "Compor a peça" sem o guard SpotComposedEnabledGuard.');
  return config;
}

/** Monta a configuração do modo a partir do ambiente; `null` quando o token `spot` não está em `MC_FORMATS`. */
export function spotComposedConfig(
  env: NodeJS.ProcessEnv = process.env,
): SpotComposedConfig | null {
  if (!isSpotFormatEnabled(env)) return null;
  const config = parseSpotConfig(env);
  return {
    ...spotComposedConfigView(config),
    // o compositor não tem duração mínima (a do motor ainda vale no planejador)
    durationS: { min: 0, max: config.audioMaxS },
    tierCeilingUsd: config.tierCeilingUsd,
    tiers: spotTiersView(env),
    presets: SPOT_PRESETS,
    engineConfig: config,
    engines: spotEngines(env),
  };
}
