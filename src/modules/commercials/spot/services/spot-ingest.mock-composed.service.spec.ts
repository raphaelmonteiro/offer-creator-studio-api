import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { FFMPEG_FIXTURES_ENABLED } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import { McCutoutQualityService } from '../../services/mc-cutout-quality.service';
import type { SpotClipComposed } from '../domain/spot-clip-composed';
import type { MockClipComposed } from '../domain/spot-clip-mock-geometry';
import { composedEnginePlacement } from '../domain/spot-composed-engine-placement';
import { ClipContext } from './spot-clip-candidate.service';
import { mockClipBuffer } from './spot-clip-mock';
import { SpotComposedClipService } from './spot-composed-clip.service';
import { ingestContext } from './spot-ingest-context.testutil';
import { ingestServiceWith } from './spot-ingest-service.testutil';
import { sineAudio } from './spot-sine-audio.testutil';
import { webmFirstFrame } from './spot-webm-first-frame.testutil';

/**
 * O clipe do provedor falso no modo "Compor a peça", com ffmpeg REAL, do clipe falso ao ingest com matte (change 62, task
 * 1.21): o clipe sai na razão da imagem do motor, com a cor-chave de fundo, e chega à revisão escolhível (enquadramento e
 * conferência de recorte passam, o WebM tem alfa). Roda SOMENTE com `MC_TEST_FFMPEG=1` (no host sem ffmpeg, na imagem
 * `chroma-x-remotion-glibc:probe`).
 */
const describeIf = FFMPEG_FIXTURES_ENABLED ? describe : describe.skip;
jest.setTimeout(180_000);

const KEY = '#00B140' as const;
const HEDRA_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'];
/** A imagem que o motor recebeu: a figura 300 x 600 na razão (a conta de `composedEngineImage`). */
const tileOf = (ratio: number) =>
  composedEnginePlacement({ width: 300, height: 600 }, ratio).canvas;

describeIf('clipe do provedor falso no modo "Compor a peça" (MC_TEST_FFMPEG=1)', () => {
  const runner = new FfmpegRunner({ get: (_key: string, fallback?: string) => fallback } as never);
  let dir: string;
  let audio: Buffer;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-ingest-mock-composed-'));
    audio = await sineAudio(dir);
  });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  /** O ingest real (matte e conferência de recorte) do `clip`, com a entrada do motor na razão `ratio`. */
  async function ingestAt(ratio: number, context: ClipContext, clip: Buffer) {
    const tile = tileOf(ratio);
    const image = await sharp({ create: { ...tile, channels: 3, background: KEY } })
      .png()
      .toBuffer();
    return ingestServiceWith({
      runner,
      audio,
      modelImage: { image, ...tile },
      composedClip: new SpotComposedClipService(runner, new McCutoutQualityService(runner)),
    }).ingest(context, clip);
  }

  /** A região no meio da arte: nenhuma borda dela coincide com a do quadro, então só `openEdges` libera uma. */
  const ctx = (framing: SpotClipComposed['framing']) =>
    ingestContext({
      region: { x: 0.1, y: 0.1, w: 0.5, h: 0.8 },
      aspectRatios: HEDRA_RATIOS,
      composed: { keyColor: KEY, framing },
    });

  const clipOf = (ratio: number, scenario: 'ok' | 'cropped' = 'ok') => {
    const composed: MockClipComposed = { keyColor: KEY, ratio };
    return mockClipBuffer(runner, 2000, scenario, composed);
  };

  const alphaAt = (f: { data: Buffer; width: number }, x: number, y: number) =>
    f.data[(y * f.width + x) * 4 + 3];

  it.each(
    HEDRA_RATIOS.map((label) => [label, Number(label.split(':')[0]) / Number(label.split(':')[1])]),
  )(
    'razão %s, personagem inteiro: o enquadramento e o recorte passam e o clipe sai em WebM com alfa',
    async (_label, ratio) => {
      const result = await ingestAt(ratio, ctx('full'), await clipOf(ratio));

      expect(result).toMatchObject({ extension: 'webm', mimeType: 'video/webm' });
      expect(result.measured).toMatchObject({ alpha: true, keyColor: KEY });
      expect((result.measured as { originalWidthPx: number }).originalWidthPx).toBe(
        (result.measured as { widthPx: number }).widthPx,
      ); // nenhum corte no conform: o clipe já sai na razão da entrada
      expect(result.framing.ok).toBe(true);
      expect(result.framing.reason).not.toBe('CROPPED_EDGE');
      expect(result.framing.reason).not.toBe('CUTOUT_LEFTOVER');
    },
  );

  it('o fundo do clipe falso sai transparente e o retângulo, opaco: a caixa do fundo não vai ao vídeo', async () => {
    const result = await ingestAt(9 / 16, ctx('bust'), await clipOf(9 / 16));
    const frame = await webmFirstFrame(dir, result.file);

    expect(alphaAt(frame, 3, 3)).toBe(0);
    expect(alphaAt(frame, frame.width - 4, frame.height - 4)).toBe(0);
    expect(
      alphaAt(frame, Math.floor(frame.width / 2), Math.floor(frame.height / 2)),
    ).toBeGreaterThan(200);
  });

  it('cropped: o retângulo encosta no topo e a tomada reprova por CROPPED_EDGE também no modo novo', async () => {
    const result = await ingestAt(9 / 16, ctx('full'), await clipOf(9 / 16, 'cropped'));

    expect(result.framing).toMatchObject({ ok: false, reason: 'CROPPED_EDGE', edges: ['top'] });
  });

  it('a causa do defeito: o clipe de sempre (cinza 320 x 280), cortado para 9:16, varre de ponta a ponta e reprova nas laterais', async () => {
    const result = await ingestAt(9 / 16, ctx('full'), await mockClipBuffer(runner, 2000, 'ok'));

    expect(result.framing).toMatchObject({
      ok: false,
      reason: 'CROPPED_EDGE',
      edges: ['left', 'right'],
    });
    expect(result.framing.bbox).toMatchObject({ x: 0, w: 1 });
  });

  it('o segundo defeito, que o primeiro escondia: o clipe de sempre sem corte (razão 8:7 do próprio clipe) fica com o fundo cinza opaco e o recorte o veta', async () => {
    const result = await ingestAt(320 / 280, ctx('full'), await mockClipBuffer(runner, 2000, 'ok'));

    expect(result.framing).toMatchObject({
      ok: false,
      reason: 'CUTOUT_LEFTOVER',
      cutoutReasons: ['matte_full'],
    });
  });
});
