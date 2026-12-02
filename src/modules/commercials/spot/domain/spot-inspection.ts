/**
 * Inspeção de visão da tomada (design 10.6 passo 5): SINALIZAÇÃO. Texto e rosto/personagem
 * inventados viram nota em pt-BR para o gate humano; nunca regera e nunca bloqueia.
 */
export const SPOT_INSPECTION_PROMPT = [
  'The FIRST image is the still that was given to a video model. It contains NO text and shows the reference character.',
  'The next images are frames of the generated video.',
  'Answer ONLY with JSON: {"inventedText": boolean, "inventedFace": boolean}.',
  'inventedText is true if ANY legible text, digits, prices or lettered logos appear in the video frames.',
  'inventedFace is true if a human face or a character that is NOT the reference character appears, or the reference face changed identity.',
  'Ignore plain colored panels and ordinary background shapes.',
].join(' ');

export interface InspectionVerdict {
  inventedText: boolean;
  inventedFace: boolean;
}

/** Resposta da visão → veredito; `null` quando não é o JSON esperado (vira "não conferido"). */
export function parseInspectionVerdict(raw: string): InspectionVerdict | null {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { inventedText?: unknown; inventedFace?: unknown };
    if (typeof parsed.inventedText !== 'boolean' || typeof parsed.inventedFace !== 'boolean') {
      return null;
    }
    return { inventedText: parsed.inventedText, inventedFace: parsed.inventedFace };
  } catch {
    return null;
  }
}

export interface CandidateInspection {
  status: 'ok' | 'flagged' | 'unavailable';
  inventedText?: boolean;
  inventedFace?: boolean;
  notes: string[];
}

export const INSPECTION_UNAVAILABLE_NOTE = 'Não foi possível conferir automaticamente.';

/** `inspection` do candidato (jsonb) a partir do veredito; `full_frame` explica por que o texto importa. */
export function inspectionFrom(
  verdict: InspectionVerdict | null,
  mode: 'over_art' | 'full_frame',
): CandidateInspection {
  if (!verdict) return { status: 'unavailable', notes: [INSPECTION_UNAVAILABLE_NOTE] };
  const notes: string[] = [];
  if (verdict.inventedText) {
    notes.push(
      mode === 'full_frame'
        ? 'Possível texto inventado no quadro. A arte é refeita por código, mas confira o slogan e o rodapé.'
        : 'Possível texto inventado no vídeo.',
    );
  }
  if (verdict.inventedFace) notes.push('Possível rosto ou personagem inventado.');
  return {
    status: notes.length > 0 ? 'flagged' : 'ok',
    inventedText: verdict.inventedText,
    inventedFace: verdict.inventedFace,
    notes,
  };
}

/** `MC_SPOT_INSPECT_MOCK=ok|text|face|down` (só com provedor falso). */
export type InspectMock = 'ok' | 'text' | 'face' | 'down';

export function inspectMock(env: NodeJS.ProcessEnv = process.env): InspectMock {
  const raw = env.MC_SPOT_INSPECT_MOCK?.trim().toLowerCase() || 'ok';
  if (raw !== 'ok' && raw !== 'text' && raw !== 'face' && raw !== 'down') {
    throw new Error(
      `MC_SPOT_INSPECT_MOCK: valor inválido "${raw}" (aceitos: ok, text, face, down)`,
    );
  }
  return raw;
}
