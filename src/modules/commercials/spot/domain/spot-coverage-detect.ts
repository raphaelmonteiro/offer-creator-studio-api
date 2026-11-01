import { SPOT_COVERAGE_KINDS, SpotBox, SpotCoverageKind } from './spot-document';

/** Prompt da sugestão de cobertura (design 10.5): todo texto, preço, foto e logo da arte, em frações. */
export const SPOT_COVERAGE_DETECT_PROMPT = [
  'You are mapping an advertising image (a supermarket promotion art) so that a character can be placed without covering anything important.',
  'List EVERY region that shows text (headline, product name, footer, slogan, small print), a price, a product photo or a logo.',
  'Also locate the CHARACTER (mascot or person) drawn in the image: one tight box around the whole character INCLUDING anything it holds or carries (bread, basket, sign, bag). Use null when no character is visible.',
  'Answer ONLY with JSON: {"regions":[{"kind":"price|name|photo|logo|text","x":0..1,"y":0..1,"w":0..1,"h":0..1,"confidence":0..1}],"character":{"x":0..1,"y":0..1,"w":0..1,"h":0..1}|null}.',
  'Boxes are fractions of the image, origin at the top-left corner. Use "text" for any text that is not a price or a product name. Use [] when there is nothing. The character is never listed in "regions".',
].join(' ');

/** Sugestão de região (design 7.3, rota 6): nada é gravado, o operador confirma. */
export interface CoverageRegionSuggestion {
  id: string;
  kind: SpotCoverageKind;
  box: SpotBox;
  origin: 'detected';
  confidence: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function toSuggestion(raw: unknown, index: number): CoverageRegionSuggestion | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = (SPOT_COVERAGE_KINDS as readonly unknown[]).includes(r.kind)
    ? (r.kind as SpotCoverageKind)
    : 'text';
  const nums = [r.x, r.y, r.w, r.h].map(Number);
  if (!nums.every(Number.isFinite)) return null;
  const x = clamp01(nums[0]);
  const y = clamp01(nums[1]);
  const w = Math.min(nums[2], 1 - x);
  const h = Math.min(nums[3], 1 - y);
  if (w <= 0 || h <= 0) return null;
  const confidence = Number.isFinite(Number(r.confidence)) ? clamp01(Number(r.confidence)) : 0.5;
  return { id: `det-${index + 1}`, kind, box: { x, y, w, h }, origin: 'detected', confidence };
}

/** Resposta da visão → sugestões; `null` quando não é o JSON esperado. */
export function parseCoverageDetect(raw: string): CoverageRegionSuggestion[] | null {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { regions?: unknown };
    if (!Array.isArray(parsed.regions)) return null;
    return parsed.regions
      .map((r, i) => toSuggestion(r, i))
      .filter((r): r is CoverageRegionSuggestion => r !== null);
  } catch {
    return null;
  }
}

function toBox(raw: unknown): SpotBox | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const nums = [r.x, r.y, r.w, r.h].map(Number);
  if (raw == null || typeof raw !== 'object' || !nums.every(Number.isFinite)) return null;
  const x = clamp01(nums[0]);
  const y = clamp01(nums[1]);
  const w = Math.min(nums[2], 1 - x);
  const h = Math.min(nums[3], 1 - y);
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/**
 * Caixa do personagem da resposta da visão (D53): `SpotBox` limitada ao quadro; `null` quando a
 * visão disse que não há personagem (ou a caixa é inválida); `undefined` quando a resposta não traz
 * o campo (a detecção não informou, a regra não bloqueia).
 */
export function parseCharacterBox(raw: string): SpotBox | null | undefined {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return undefined;
  try {
    const parsed = JSON.parse(match[0]) as { character?: unknown };
    if (!('character' in parsed)) return undefined;
    return toBox(parsed.character);
  } catch {
    return undefined;
  }
}

/** Sugestão fixa do provedor falso (sem visão paga): preço e texto de rodapé. */
export const SPOT_COVERAGE_DETECT_MOCK: CoverageRegionSuggestion[] = [
  {
    id: 'det-1',
    kind: 'price',
    box: { x: 0.55, y: 0.5, w: 0.3, h: 0.12 },
    origin: 'detected',
    confidence: 0.9,
  },
  {
    id: 'det-2',
    kind: 'text',
    box: { x: 0.05, y: 0.9, w: 0.9, h: 0.06 },
    origin: 'detected',
    confidence: 0.8,
  },
];
