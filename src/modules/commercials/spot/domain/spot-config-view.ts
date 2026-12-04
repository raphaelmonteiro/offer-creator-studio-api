import { isSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { parseSpotConfig, SpotConfig, spotEngines } from './spot-engine-config';
import { SPOT_GENERATE_ANOTHER_MAX } from './spot-limits';
import { SPOT_CANDIDATES_PER_ROUND } from './spot-planner';
import { SPOT_PRESETS } from './spot-document';
import {
  SPOT_COMPOSE_CHARACTER_MIN_HEIGHT_PCT,
  SPOT_COMPOSE_DEFAULT_FORMAT,
  SPOT_COMPOSE_FORMATS,
  SPOT_COMPOSE_FREE_TEXTS_MAX,
  SPOT_COMPOSE_LOGO_MIN_WIDTH_PCT,
  SPOT_COMPOSE_TEXT_MAX,
  SPOT_COMPOSE_TEXT_SIZE_PCT,
} from './spot-compose-limits';
import { SPOT_PIECE_FORMATS, SpotPieceFormat } from './spot-piece-layout';
import { SPOT_PIECE_NAME_MAX, SPOT_PIECE_UNIT_MAX } from './spot-piece-descriptor';
import { SPOT_REGION_LIMITS } from './spot-region';

/**
 * Bloco `spot.composed` (modo "Compor a peça"): só existe com o modo disponível. O único campo em US$ é
 * `aiBackgroundUnitUsd` (estimativa do fundo por IA, change 58; 56 D-23 e 58 D-1); os modos atuais seguem em créditos.
 */
export interface SpotComposedConfigView {
  formats: ReadonlyArray<{ id: SpotPieceFormat; label: string; width: number; height: number }>;
  defaultFormat: SpotPieceFormat;
  cardsMax: number;
  spokenMax: number;
  aiBackgroundsMax: number;
  /** US$ estimados por fundo por IA (`MC_SPOT_BACKGROUND_ESTIMATE_USD`, padrão 0,13): a tela escreve "≈ US$ 0,13". */
  aiBackgroundUnitUsd: number;
  logoMinWidthPct: number;
  characterMinHeightPct: number;
  textSizePct: typeof SPOT_COMPOSE_TEXT_SIZE_PCT;
  textMax: typeof SPOT_COMPOSE_TEXT_MAX;
  freeTextsMax: number;
}

export interface SpotConfigView {
  durationS: { min: number; max: number };
  offers: { min: number; max: number };
  presets: readonly string[];
  maxGenerateAnother: number;
  candidatesPerRound: number;
  tiers: Array<{
    id: 'economico' | 'premium';
    available: boolean;
    modes: Array<'over_art' | 'full_frame'>;
  }>;
  regionLimits: { minSide: number; maxSide: number };
  /** Preparar o roteiro (TTS + conferência) custa até isto, em créditos. */
  prepareEstimateCredits: number;
  /** "Montar a peça agora" (spot-grade-gerada, design 10): `available` = autoverificação de fonte/`sharp`. */
  generatedArt: {
    available: boolean;
    formats: readonly SpotPieceFormat[];
    defaultFormat: SpotPieceFormat;
    nameMax: number;
    unitMax: number;
  };
  /** Só com `MC_SPOT_COMPOSED_ENABLED=true`; sem o modo a chave não existe e o resto da resposta não muda. */
  composed?: SpotComposedConfigView;
}

/** Qualidades e os modos de cada uma (`spot.tiers`): o premium só está disponível com o motor ligado. */
export function spotTiersView(env: NodeJS.ProcessEnv = process.env): SpotConfigView['tiers'] {
  const engines = spotEngines(env);
  return [
    {
      id: 'economico',
      available: true,
      modes: engines.hedra_c3.fundoPreservado ? ['over_art', 'full_frame'] : ['over_art'],
    },
    {
      id: 'premium',
      available: engines.omnihuman_v2.enabled,
      modes: engines.omnihuman_v2.fundoPreservado ? ['over_art', 'full_frame'] : ['over_art'],
    },
  ];
}

/** O bloco `spot.composed` com os limites desta configuração (`spokenMax` é o `MC_SPOT_OFFERS_MAX` de hoje). */
export function spotComposedConfigView(config: SpotConfig): SpotComposedConfigView {
  return {
    formats: SPOT_COMPOSE_FORMATS,
    defaultFormat: SPOT_COMPOSE_DEFAULT_FORMAT,
    cardsMax: config.composedCardsMax,
    spokenMax: config.offersMax,
    aiBackgroundsMax: config.backgroundMaxPerPiece,
    aiBackgroundUnitUsd: config.backgroundEstimateUsd,
    logoMinWidthPct: SPOT_COMPOSE_LOGO_MIN_WIDTH_PCT,
    characterMinHeightPct: SPOT_COMPOSE_CHARACTER_MIN_HEIGHT_PCT,
    textSizePct: SPOT_COMPOSE_TEXT_SIZE_PCT,
    textMax: SPOT_COMPOSE_TEXT_MAX,
    freeTextsMax: SPOT_COMPOSE_FREE_TEXTS_MAX,
  };
}

/**
 * Bloco `spot` de `GET config` (design 7.1): `null` quando o token `spot` não está em `MC_FORMATS`.
 * O premium só aparece disponível com `MC_SPOT_PREMIUM_ENABLED`; `full_frame` só onde o motor
 * tem `fundoPreservado`. Nenhum US$ sai daqui.
 */
export function spotConfigView(
  env: NodeJS.ProcessEnv = process.env,
  generatedArtAvailable = false,
): SpotConfigView | null {
  if (!isSpotFormatEnabled(env)) return null;
  const config = parseSpotConfig(env);
  const view: SpotConfigView = {
    durationS: { min: config.audioMinS, max: config.audioMaxS },
    offers: { min: 1, max: config.offersMax },
    presets: SPOT_PRESETS,
    maxGenerateAnother: SPOT_GENERATE_ANOTHER_MAX,
    candidatesPerRound: SPOT_CANDIDATES_PER_ROUND,
    tiers: spotTiersView(env),
    regionLimits: { ...SPOT_REGION_LIMITS },
    prepareEstimateCredits: 1,
    generatedArt: {
      available: generatedArtAvailable,
      formats: SPOT_PIECE_FORMATS,
      defaultFormat: '4:5',
      nameMax: SPOT_PIECE_NAME_MAX,
      unitMax: SPOT_PIECE_UNIT_MAX,
    },
  };
  if (config.composedEnabled) view.composed = spotComposedConfigView(config);
  return view;
}
