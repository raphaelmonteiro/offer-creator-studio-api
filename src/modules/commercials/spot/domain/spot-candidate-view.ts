import type { SpotCompiledWarning } from './spot-compiled';
import { isCandidateSelectable } from './spot-review';

/** Linha do candidato como o mapeamento precisa (campos da entidade, sem import de TypeORM). */
export interface CandidateRow {
  id: string;
  round: number;
  idx: number;
  status: 'pending' | 'generating' | 'ready' | 'failed';
  assetId: string | null;
  measured: Record<string, unknown> | null;
  framing: Record<string, unknown> | null;
  inspection: Record<string, unknown> | null;
  vetoes: string[];
  chosen: boolean;
  failure: Record<string, unknown> | null;
  engineKey: string;
}

const UNCHECKED = 'Não foi possível conferir automaticamente.';

/** Avisos do STT (preço/nome falado) que acompanham as tomadas: sinalização em pt-BR, nunca bloqueio. */
export function spokenNotes(warnings: SpotCompiledWarning[]): string[] {
  return warnings.filter((w) => w.code.startsWith('SPOKEN_')).map((w) => w.message);
}

/** `SpotCandidateView` da seção 7.2 (sem ids internos; URL do clipe resolvida pelo chamador). */
export function candidateView(
  row: CandidateRow,
  clipUrl: string | null,
  notes: string[],
  promptSupported: boolean,
) {
  const framingOk = row.framing?.ok !== false;
  const inspection = row.inspection as { status?: string; notes?: string[] } | null;
  const failure = row.failure as { code: string; message: string; action?: string | null } | null;
  return {
    id: row.id,
    round: row.round,
    idx: row.idx,
    status: row.status,
    clipUrl: row.status === 'ready' ? clipUrl : null,
    durationMs: typeof row.measured?.durationMs === 'number' ? row.measured.durationMs : null,
    vetoes: row.vetoes,
    chosen: row.chosen,
    selectable: isCandidateSelectable(row),
    framing: {
      ok: framingOk,
      // ok com mensagem = aviso (ex.: alinhamento incerto); reprovado sempre explica
      message: framingOk
        ? typeof row.framing?.message === 'string'
          ? row.framing.message
          : null
        : String(row.framing?.message ?? 'O personagem ficou cortado na janela.'),
    },
    inspection: {
      status: (inspection?.status ?? 'unavailable') as 'ok' | 'flagged' | 'unavailable',
      notes: [...(inspection ? (inspection.notes ?? []) : [UNCHECKED]), ...notes],
    },
    engineNotes: promptSupported ? [] : ['PRESET_NOT_APPLIED'],
    failure: failure
      ? { code: failure.code, message: failure.message, action: failure.action ?? null }
      : null,
  };
}
