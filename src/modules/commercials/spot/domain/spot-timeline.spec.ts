import { ElevenLabsAlignment } from '../../domain/mc-captions';
import { SpotDocument } from './spot-document';
import { beatSpeechWindowMs, buildHighlights, buildSpotTimeline } from './spot-timeline';

/** Alinhamento de 1 caractere por 100 ms, com pausa inicial e final de 0,1 s. */
function alignment(text: string, leadS = 0.1): ElevenLabsAlignment {
  const characters = [...text];
  return {
    characters,
    character_start_times_seconds: characters.map((_, i) => leadS + i * 0.1),
    character_end_times_seconds: characters.map((_, i) => leadS + (i + 1) * 0.1),
  };
}

describe('buildSpotTimeline — soma das durações medidas + 200 ms entre beats', () => {
  it('5 TTS: início do beat i = Σ (dur[j] + 200)', () => {
    const durations = [1115, 3947, 3483, 3669, 4319];
    const { beats, totalMs } = buildSpotTimeline(
      durations.map((durationMs, i) => ({ beatId: `b${i}`, durationMs, alignment: null })),
    );
    expect(beats[0].startMs).toBe(0);
    expect(beats[1].startMs).toBe(1115 + 200);
    expect(beats[4].startMs).toBe(1115 + 3947 + 3483 + 3669 + 4 * 200);
    expect(totalMs).toBe(durations.reduce((a, b) => a + b, 0) + 4 * 200);
    expect(beats[4].endMs).toBe(totalMs);
  });

  it('a janela de fala real (primeiro a último caractere) soma-se ao início do beat', () => {
    const { beats } = buildSpotTimeline([
      { beatId: 'a', durationMs: 1000, alignment: null },
      { beatId: 'b', durationMs: 2000, alignment: alignment('oi mundo') },
    ]);
    expect(beats[1].startMs).toBe(1200);
    expect(beats[1].speechStartMs).toBe(1200 + 100);
    expect(beats[1].speechEndMs).toBe(1200 + 900);
  });

  it('sem alinhamento, o beat inteiro conta como fala', () => {
    expect(beatSpeechWindowMs({ beatId: 'a', durationMs: 1500, alignment: null })).toEqual({
      startMs: 0,
      endMs: 1500,
    });
  });
});

describe('buildHighlights — destaque por beat', () => {
  const region = (id: string, kind: string, offerBeatId: string | null) => ({
    id,
    kind,
    box: { x: 0, y: 0, w: 0.1, h: 0.1 },
    offerBeatId,
    layer: { source: 'art_pixels' },
  });
  const document = {
    beats: [
      { id: 'open', kind: 'opening', text: 'oi' },
      { id: 'o1', kind: 'offer' },
      { id: 'o2', kind: 'offer' },
      { id: 'close', kind: 'closing', text: 'tchau' },
    ],
    coverage: {
      regions: [
        region('p1', 'price', 'o1'),
        region('n1', 'name', 'o1'),
        region('p2', 'price', 'o2'),
        region('logo', 'logo', null),
      ],
    },
  } as unknown as Pick<SpotDocument, 'beats' | 'coverage'>;
  const timing = (beatId: string, from: number, to: number) => ({
    beatId,
    startMs: from,
    endMs: to,
    speechStartMs: from,
    speechEndMs: to,
    durationMs: to - from,
  });

  it('oferta destaca os blocos dela enquanto é falada; fechamento o logo; abertura nada', () => {
    const highlights = buildHighlights(document, [
      timing('open', 0, 1000),
      timing('o1', 1200, 4000),
      timing('o2', 4200, 7000),
      timing('close', 7200, 9000),
    ]);
    expect(highlights).toEqual([
      { coverageRegionIds: ['p1', 'n1'], fromMs: 1200, toMs: 4000 },
      { coverageRegionIds: ['p2'], fromMs: 4200, toMs: 7000 },
      { coverageRegionIds: ['logo'], fromMs: 7200, toMs: 9000 },
    ]);
  });
});
