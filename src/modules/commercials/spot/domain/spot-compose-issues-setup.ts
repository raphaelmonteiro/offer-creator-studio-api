import { composeIssue, SpotComposeIssueRule } from './spot-compose-issue';

const TIER_LABEL = { economico: 'Econômico', premium: 'Premium' } as const;
const OTHER_TIER = { economico: 'premium', premium: 'economico' } as const;

/** A qualidade guardada não está liberada neste ambiente: salvar não confere, a leitura e o salvamento avisam. */
export const tierUnavailableIssue: SpotComposeIssueRule = ({ tier, config }) => {
  if (config.tiers.find((candidate) => candidate.id === tier)?.available) return [];
  return [
    composeIssue(
      'SPOT_COMPOSE_TIER_UNAVAILABLE',
      `A qualidade ${TIER_LABEL[tier]} não está liberada neste ambiente. Escolha ${TIER_LABEL[OTHER_TIER[tier]]} para criar o vídeo.`,
      { field: 'tier' },
    ),
  ];
};

/** O gesto guardado saiu de `spot.presets`. */
export const presetUnavailableIssue: SpotComposeIssueRule = ({ preset, config }) =>
  config.presets.includes(preset)
    ? []
    : [
        composeIssue(
          'SPOT_COMPOSE_PRESET_UNAVAILABLE',
          'O gesto salvo não existe mais. Escolha outro gesto.',
          { field: 'preset' },
        ),
      ];
