import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import {
  cutoutFigureSvg,
  ffmpeg,
  FFMPEG_FIXTURES_ENABLED,
  imageClip,
} from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import { McCutoutQualityService } from '../../services/mc-cutout-quality.service';
import type { SpotClipComposed } from '../domain/spot-clip-composed';
import { ClipContext } from './spot-clip-candidate.service';
import { SpotComposedClipService } from './spot-composed-clip.service';
import { SpotIngestService } from './spot-ingest.service';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';

/**
 * Matte do clipe só no modo novo, com ffmpeg REAL e dois clipes de fixture gerados na hora, sem provedor (change 61,
 * task 1.9, D-17 e D-20): a figura de teste sobre #00B140 (limpo) e sobre um céu de fim de tarde (resto de fundo). Roda SOMENTE com
 * `MC_TEST_FFMPEG=1`.
 */
/** Céu de fim de tarde: longe da chave no croma, então o `chromakey` não o apaga (o azul-claro de dia foi apagado). */
const SUNSET_SKY = '#E8A060';
const describeIf = FFMPEG_FIXTURES_ENABLED ? describe : describe.skip;
jest.setTimeout(180_000);

describeIf('SpotIngestService, matte do clipe no modo novo (MC_TEST_FFMPEG=1)', () => {
  const runner = new FfmpegRunner({ get: (_key: string, fallback?: string) => fallback } as never);
  const composedClip = new SpotComposedClipService(runner, new McCutoutQualityService(runner));
  const matte = jest.spyOn(composedClip, 'matte');
  const verify = jest.spyOn(McCutoutQualityService.prototype, 'verifyClips');
  let dir: string;
  let audio: Buffer;
  let sent: Buffer;
  const clips: Record<string, Buffer> = {};

  async function clipOn(name: string, background: string): Promise<Buffer> {
    const png = path.join(dir, `${name}.png`);
    await sharp(Buffer.from(cutoutFigureSvg(background)))
      .png()
      .toFile(png);
    const mp4 = path.join(dir, `${name}.mp4`);
    await imageClip(mp4, png, 2);
    return fs.readFile(mp4);
  }

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-ingest-composed-'));
    const mp3 = path.join(dir, 'a.mp3');
    await ffmpeg([
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      mp3,
    ]);
    audio = await fs.readFile(mp3);
    sent = await sharp({ create: { width: 720, height: 1440, channels: 3, background: '#00B140' } })
      .png()
      .toBuffer();
    clips.clean = await clipOn('clean', '#00B140');
    clips.sky = await clipOn('sky', SUNSET_SKY);
  });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));
  beforeEach(() => {
    matte.mockClear();
    verify.mockClear();
  });

  function service() {
    const dataSource = {
      getRepository: () => ({
        findOneBy: async ({ id }: { id: string }) => ({ fileUrl: `/uploads/${id}` }),
      }),
    };
    const storage = {
      readUploadsFile: async (url: string) => (url.endsWith('audio-1') ? audio : sent),
    };
    const modelFacing = { build: async () => ({ image: sent, width: 720, height: 1440 }) };
    const inspection = {
      needsFrames: () => false,
      inspect: jest.fn(async () => ({ status: 'ok', notes: [] as string[] })),
    };
    return new SpotIngestService(
      dataSource as never,
      runner,
      storage as never,
      modelFacing as never,
      inspection as never,
      composedClip,
    );
  }

  const ctx = (composed?: SpotClipComposed) =>
    ({
      spot: { id: 's', userId: 'u' },
      version: { id: 'v' },
      compiled: compiledFixture(2000),
      document: spotDocFixture(),
      candidate: { id: 'c' },
      execution: { id: 'e', attempt: 1 },
      engine: { aspectRatios: ['9:16'] },
      ...(composed ? { composed } : {}),
    }) as never as ClipContext;

  /** O primeiro quadro do WebM decodificado com o decodificador VP9 (o que lê o alfa), em RGBA. */
  async function firstFrame(
    webm: Buffer,
  ): Promise<{ data: Buffer; width: number; height: number }> {
    const file = path.join(dir, `decoded-${Date.now()}.webm`);
    await fs.writeFile(file, webm);
    const png = `${file}.png`;
    await ffmpeg([
      '-y',
      '-loglevel',
      'error',
      '-c:v',
      'libvpx-vp9',
      '-i',
      file,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgba',
      png,
    ]);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  }

  const alphaAt = (frame: { data: Buffer; width: number }, x: number, y: number) =>
    frame.data[(y * frame.width + x) * 4 + 3];

  it('clipe limpo: o clipe salvo é WebM com alfa, os pixels da chave ficam transparentes e a tomada passa', async () => {
    const result = await service().ingest(ctx({ keyColor: '#00B140' }), clips.clean);
    expect(result).toMatchObject({ extension: 'webm', mimeType: 'video/webm' });
    expect(result.measured).toMatchObject({ alpha: true, keyColor: '#00B140' });
    expect(result.framing.ok).toBe(true);
    expect(result.framing.reason).not.toBe('CUTOUT_LEFTOVER');
    const frame = await firstFrame(result.file);
    expect(alphaAt(frame, 5, 5)).toBe(0); // o canto: a cor-chave virou transparente
    expect(alphaAt(frame, 360, 1000)).toBe(255); // o corpo da figura fica opaco
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('resto de fundo (um céu atrás do personagem): a tomada fica vetada com CUTOUT_LEFTOVER', async () => {
    const result = await service().ingest(ctx({ keyColor: '#00B140' }), clips.sky);
    expect(result.framing).toMatchObject({ ok: false, reason: 'CUTOUT_LEFTOVER' });
    expect(result.framing.cutoutReasons).toEqual(['matte_full']); // o céu fica opaco: o recorte pegou o quadro inteiro
  });

  it('modo atual: o clipe segue MP4, sem matte e sem a conferência de recorte', async () => {
    const result = await service().ingest(ctx(), clips.sky);
    expect(result).toMatchObject({ extension: 'mp4', mimeType: 'video/mp4' });
    expect(result.measured).not.toHaveProperty('alpha');
    expect(result.framing.reason).not.toBe('CUTOUT_LEFTOVER');
    expect(matte).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });
});
