import { createHash } from 'crypto';
import type { SpotPreset } from './spot-document';

/** Candidatos por rodada usam as variantes `2r + idx` (rodada 0 → v0/v1, 1 → v2/v3, 2 → v4/v5). */
export const SPOT_PRESET_VARIANTS = 6;

const FRAME = 'One continuous take, fixed camera.';
const NO_TEXT = 'No text, no letters, no logos anywhere.';

/** Frase de direção por preset (design 8.9; base: `docs/evidence/bakeoff-2026-11/prompts/`). */
const DIRECTION: Record<SpotPreset, (subject: string, side: 'left' | 'right') => string> = {
  apresenta: (subject) =>
    `${subject} speaks to the camera with natural expressions and small hand gestures, presenting the offers with an open hand.`,
  aponta: (subject, side) =>
    `${subject} speaks to the camera, points with one hand toward the ${side} side of the frame where the offers are, then looks back at the camera and smiles.`,
  comemora: (subject) =>
    `${subject} celebrates while speaking: waves a hand, then raises both hands in joy and smiles at the camera.`,
};

/** Oração curta de variação: tomadas diferentes diferem por variante e/ou seed. */
const VARIATION: readonly string[] = [
  'a slight friendly head bob.',
  'a warm smile at the end of each sentence.',
  'eyes blinking naturally, relaxed shoulders.',
  'a small nod when each price is said.',
  'a gentle tilt of the head while talking.',
  'lively eyebrows and a bright smile.',
];

/**
 * Índice da variante da tomada `idx` da rodada `round`: as rodadas seguidas variam a primeira tomada, e a segunda (a
 * automática) fica meia volta adiante.
 */
export function presetVariantIndex(round: number, idx: number): number {
  return (round + idx * (SPOT_PRESET_VARIANTS / 2)) % SPOT_PRESET_VARIANTS;
}

/** `apresenta/v2`: preset + variante, gravado em `mc_spot_candidates.variant`. */
export function presetVariantLabel(preset: SpotPreset, variantIndex: number): string {
  return `${preset}/v${variantIndex}`;
}

/** Seed determinística (32 bits) por versão, rodada e tomada; só vai a motor com `seed.supported`. */
export function candidateSeed(versionId: string, round: number, idx: number): number {
  const digest = createHash('sha256').update(`${versionId}|${round}|${idx}`).digest();
  return digest.readUInt32BE(0);
}

/** Fundo do recorte em palavras do prompt, pela cor mediana da borda. */
export function describeBackground(rgb: [number, number, number]): string {
  const [r, g, b] = rgb;
  if (r > 235 && g > 235 && b > 235) return 'white';
  if (b > r + 30 && b > g + 10) return 'blue gradient';
  return 'plain';
}

/** Lado do quadro oposto ao canto da região (para o preset "aponta"). */
export function sideOppositeRegion(region: { x: number; w: number }): 'left' | 'right' {
  return region.x + region.w / 2 < 0.5 ? 'right' : 'left';
}

export interface PresetPromptInput {
  preset: SpotPreset;
  subject: string;
  /** Palavras do fundo (`describeBackground`). */
  background: string;
  side: 'left' | 'right';
  variantIndex: number;
}

/** Prompt em inglês, curto (< 700 caracteres), com a moldura fixa do bake-off. */
export function buildPresetPrompt(input: PresetPromptInput): string {
  const subject = input.subject.trim() || 'The character';
  const variation = VARIATION[input.variantIndex % VARIATION.length];
  const direction = DIRECTION[input.preset](subject, input.side);
  const parts = [
    direction,
    `With ${variation}`,
    FRAME,
    `Keep the plain ${input.background} background unchanged.`,
    NO_TEXT,
  ];
  return parts.join(' ').slice(0, 690);
}
