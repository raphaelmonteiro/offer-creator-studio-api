/** Prompt da conferência de texto legível na entrada do motor (design 10.6, `full_frame`). */
export const SPOT_TEXT_VISION_PROMPT = [
  'You are checking an image that will be given to a video generation model.',
  'Decide if ANY legible text, digits, prices, letters or logos with letters are visible.',
  'Ignore plain colored panels. Answer ONLY with JSON: {"hasText": boolean, "boxes": [{"x":0..1,"y":0..1,"w":0..1,"h":0..1}]}',
  'Boxes are fractions of the image, origin at the top-left corner. Use [] when there is no text.',
].join(' ');

export interface TextVisionResult {
  hasText: boolean;
  boxes: Array<{ x: number; y: number; w: number; h: number }>;
}

/** Resposta da visão → resultado; `null` quando não é o JSON esperado (tratada como "indisponível"). */
export function parseTextVision(raw: string): TextVisionResult | null {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { hasText?: unknown; boxes?: unknown };
    if (typeof parsed.hasText !== 'boolean') return null;
    const boxes = (Array.isArray(parsed.boxes) ? parsed.boxes : [])
      .map((b: Record<string, unknown>) => ({
        x: Number(b?.x),
        y: Number(b?.y),
        w: Number(b?.w),
        h: Number(b?.h),
      }))
      .filter((b) => [b.x, b.y, b.w, b.h].every(Number.isFinite));
    return { hasText: parsed.hasText, boxes };
  } catch {
    return null;
  }
}
