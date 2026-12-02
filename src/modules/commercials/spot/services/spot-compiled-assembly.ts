import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { beatTtsText } from '../domain/spot-beats';
import { computeCompileHash, SPOT_COMPILER_VERSION, SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { buildHighlights, buildSpotTimeline } from '../domain/spot-timeline';
import { BeatTtsResult } from './spot-tts.service';

/** Monta o `SpotCompiled` (beats com tempos, destaques, hash) a partir das peças já medidas. */
export function assembleCompiled(args: {
  document: SpotDocument;
  results: BeatTtsResult[];
  timeline: ReturnType<typeof buildSpotTimeline>;
  audioAsset: AnimationAsset;
  spliced: { durationMs: number };
}): SpotCompiled {
  const { document, results, timeline } = args;
  return {
    compileHash: computeCompileHash(document),
    compilerVersion: SPOT_COMPILER_VERSION,
    audioAssetId: args.audioAsset.id,
    totalMs: args.spliced.durationMs,
    beats: timeline.beats.map((t, i) => ({
      beatId: t.beatId,
      ttsAssetId: results[i].assetId,
      ttsText: beatTtsText(document.beats[i], document.character.lexicon),
      startMs: t.startMs,
      endMs: t.endMs,
      speechStartMs: t.speechStartMs,
      speechEndMs: t.speechEndMs,
      durationMs: t.durationMs,
      spokenCheck: null,
    })),
    highlights: buildHighlights(document, timeline.beats),
    warnings: [],
    engine: null,
  };
}
