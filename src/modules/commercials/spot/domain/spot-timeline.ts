import { ElevenLabsAlignment, speechWindowsFromAlignment } from '../../domain/mc-captions';
import { buildSpeechTimeline, MC_TALK_GAP_MS } from '../../domain/mc-talk-conform-graph';
import { SpotDocument } from './spot-document';
import { SpotCompiled } from './spot-compiled';

export interface BeatAudio {
  beatId: string;
  /** Duração MEDIDA do TTS do beat (ffprobe), nunca a estimada. */
  durationMs: number;
  alignment: ElevenLabsAlignment | null;
}

export interface TimelineBeat {
  beatId: string;
  startMs: number;
  endMs: number;
  speechStartMs: number;
  speechEndMs: number;
  durationMs: number;
}

/**
 * Janela de fala real do beat (primeiro e último caractere falado), em ms RELATIVOS ao áudio do
 * beat. Sem alinhamento válido, o beat inteiro conta como fala.
 */
export function beatSpeechWindowMs(audio: BeatAudio): { startMs: number; endMs: number } {
  const windows = speechWindowsFromAlignment(audio.alignment);
  if (windows.length === 0) return { startMs: 0, endMs: audio.durationMs };
  const start = windows[0].startS * 1000;
  const end = windows[windows.length - 1].endS * 1000;
  return {
    startMs: Math.max(0, Math.round(start)),
    endMs: Math.min(audio.durationMs, Math.round(end)),
  };
}

/**
 * Linha do tempo do plano (design 10.2): `beat[i].start = Σ (dur[j] + 200)` com a duração
 * MEDIDA de cada TTS; a janela de fala real de cada beat (destaque) soma-se ao início.
 */
export function buildSpotTimeline(
  audios: BeatAudio[],
  gapMs: number = MC_TALK_GAP_MS,
): { beats: TimelineBeat[]; totalMs: number } {
  const base = buildSpeechTimeline(
    audios.map((a) => ({ sceneId: a.beatId, durationMs: a.durationMs })),
    gapMs,
  );
  const beats = base.entries.map((entry, i): TimelineBeat => {
    const window = beatSpeechWindowMs(audios[i]);
    return {
      beatId: entry.sceneId,
      startMs: entry.startMs,
      endMs: entry.endMs,
      speechStartMs: entry.startMs + window.startMs,
      speechEndMs: entry.startMs + window.endMs,
      durationMs: entry.endMs - entry.startMs,
    };
  });
  return { beats, totalMs: base.totalMs };
}

/** Os ids das regiões que o beat destaca. Na peça composta o produto falado pode ser desligado, e o logo do fechamento só destaca se for ligado. */
function highlightedIds(
  document: Pick<SpotDocument, 'beats' | 'coverage'> & Partial<Pick<SpotDocument, 'art'>>,
  beat: SpotDocument['beats'][number],
): string[] {
  const composed = document.art?.composed?.descriptor;
  const logo = !composed || composed.highlight?.logo === true;
  const { regions } = document.coverage;
  if (beat.kind === 'offer' && composed?.highlight?.offers !== false)
    return regions.filter((r) => r.offerBeatId === beat.id).map((r) => r.id);
  if (beat.kind === 'closing' && logo)
    return regions.filter((r) => r.kind === 'logo').map((r) => r.id);
  return [];
}

/**
 * Destaque por beat: oferta destaca as regiões ligadas a ela (`offerBeatId`) enquanto é falada;
 * o fechamento destaca o logo, se houver região `logo` (na peça composta, só se ligado); a abertura não tem destaque.
 */
export function buildHighlights(
  document: Pick<SpotDocument, 'beats' | 'coverage'> & Partial<Pick<SpotDocument, 'art'>>,
  beats: TimelineBeat[],
): SpotCompiled['highlights'] {
  const byId = new Map(beats.map((b) => [b.beatId, b]));
  const out: SpotCompiled['highlights'] = [];
  for (const beat of document.beats) {
    const timing = byId.get(beat.id);
    if (!timing) continue;
    const ids = highlightedIds(document, beat);
    if (ids.length === 0) continue;
    out.push({ coverageRegionIds: ids, fromMs: timing.speechStartMs, toMs: timing.speechEndMs });
  }
  return out;
}
