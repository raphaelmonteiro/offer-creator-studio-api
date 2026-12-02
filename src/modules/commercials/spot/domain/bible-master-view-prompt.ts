import { BibleSheet } from './bible-sheet';

/** Variação de pose por candidato (3 candidatos): a identidade e o figurino nunca mudam. */
const VARIATIONS = [
  'Neutral standing pose, arms relaxed, friendly expression.',
  'Slight three-quarter turn, one hand open as if presenting something, warm smile.',
  'Standing straight facing the camera, relaxed shoulders, confident expression.',
] as const;

export const MASTER_VIEW_COUNT_DEFAULT = 3;

/** `MC_BIBLE_MASTER_VIEW_COUNT` (padrão 3, de 1 a 6); valor inválido é erro legível, nunca padrão em silêncio. */
export function masterViewCount(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.MC_BIBLE_MASTER_VIEW_COUNT?.trim();
  if (!raw) return MASTER_VIEW_COUNT_DEFAULT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 6) {
    throw new Error(`MC_BIBLE_MASTER_VIEW_COUNT: inválido ("${raw}"): esperado inteiro de 1 a 6`);
  }
  return value;
}

/**
 * Prompt da vista mestre (design 6): mesma pessoa/personagem da referência, figurino travado da
 * ficha, fundo liso. Mascote e logo usam o mesmo prompt; a referência (identidade do kit) vai
 * como imagem. Texto em inglês, como os demais prompts de imagem.
 */
export function buildMasterViewPrompt(input: {
  sheet: BibleSheet;
  idx: number;
  adjustments?: string | null;
}): string {
  const { sheet } = input;
  const wardrobe = sheet.wardrobe.map((item) => item.en).filter(Boolean);
  const doNots = sheet.canonical.doNots.filter(Boolean);
  const lines = [
    `Master reference image of ${sheet.subject}.`,
    'Edit the reference image: keep the character EXACTLY the same (face, body, colors, style); only re-pose it.',
    'Full body, head to feet, centered, on a plain light gray background. No text, no letters, no logos, no props.',
    wardrobe.length > 0 ? `Locked wardrobe, never change it: ${wardrobe.join('; ')}.` : '',
    sheet.proportions?.en ? `Proportions: ${sheet.proportions.en}.` : '',
    doNots.length > 0 ? `Never: ${doNots.join('; ')}.` : '',
    VARIATIONS[input.idx % VARIATIONS.length],
    input.adjustments?.trim() ? `Extra instruction from the user: ${input.adjustments.trim()}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}
