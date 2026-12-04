import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { ClipContext } from './spot-clip-candidate.service';
import { mockClipBuffer } from './spot-clip-mock';
import { SpotComposedClipService } from './spot-composed-clip.service';
import { SpotIngestService } from './spot-ingest.service';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';

const REAL = process.env.MC_TEST_FFMPEG === '1';
const maybe = REAL ? describe : describe.skip;

jest.setTimeout(120_000);

const run = (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg ${c}`))));
  });

maybe('SpotIngestService — ffmpeg real (MC_TEST_FFMPEG=1)', () => {
  const ffmpeg = new FfmpegRunner({ get: (_k: string, d?: string) => d } as never);
  let dir: string;
  let audio: Buffer;
  let sent: Buffer;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-ingest-'));
    const file = path.join(dir, 'a.mp3');
    await run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', file]);
    audio = await fs.readFile(file);
    sent = await sharp({
      create: { width: 486, height: 459, channels: 3, background: '#808080' },
    })
      .png()
      .toBuffer();
  });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  function service(inspect = { status: 'ok', notes: [] as string[] }) {
    const dataSource = {
      getRepository: () => ({
        findOneBy: async ({ id }: { id: string }) => ({ fileUrl: `/uploads/${id}` }),
      }),
    };
    const storage = {
      readUploadsFile: async (url: string) => (url.endsWith('audio-1') ? audio : sent),
    };
    const modelFacing = { build: async () => ({ image: sent, width: 486, height: 459 }) };
    const inspection = { needsFrames: () => false, inspect: jest.fn(async () => inspect) };
    return {
      inspection,
      ingest: new SpotIngestService(
        dataSource as never,
        ffmpeg,
        storage as never,
        modelFacing as never,
        inspection as never,
        new SpotComposedClipService(ffmpeg, {} as never),
        {} as never,
      ),
    };
  }

  const ctx = (totalMs = 2000) =>
    ({
      spot: { id: 's', userId: 'u' },
      version: { id: 'v' },
      compiled: compiledFixture(totalMs),
      document: spotDocFixture(),
      candidate: { id: 'c' },
      execution: { id: 'e', attempt: 1 },
      engine: { aspectRatios: ['1:1'] },
    }) as never as ClipContext;

  it('corta ao áudio (clipe de 3 s vira 2 s), mede a SAÍDA real e guarda a janela', async () => {
    const result = await service().ingest.ingest(ctx(), await mockClipBuffer(ffmpeg, 3000, 'ok'));
    const measured = result.measured as Record<string, any>;
    expect(Math.abs(measured.durationMs - 2000)).toBeLessThan(120);
    expect(measured).toMatchObject({ trimmedToMs: 2000, action: 'trim', fps: 30 });
    expect(measured.originalDurationMs).toBeGreaterThan(2900);
    expect(measured.widthPx % 2).toBe(0);
    expect(measured.window).toEqual(
      expect.objectContaining({ scale: expect.any(Number), score: expect.any(Number) }),
    );
    expect(result.framing.ok).toBe(true);
    expect(result.inspection.status).toBe('ok');
  });

  it('clipe 300 ms mais curto recebe o clone do último quadro (pad) e fecha na duração do áudio', async () => {
    const result = await service().ingest.ingest(ctx(), await mockClipBuffer(ffmpeg, 1800, 'ok'));
    expect((result.measured as Record<string, unknown>).action).toBe('pad');
    expect(Math.abs((result.measured as { durationMs: number }).durationMs - 2000)).toBeLessThan(
      120,
    );
  });

  it('clipe curto demais (> 300 ms) falha com clip_too_short, sem gravar nada', async () => {
    await expect(
      service().ingest.ingest(ctx(), await mockClipBuffer(ffmpeg, 1000, 'ok')),
    ).rejects.toMatchObject({ code: 'clip_too_short' });
  });

  it('movimento encostado no topo, que não é borda do quadro da arte, reprova (CROPPED_EDGE)', async () => {
    const result = await service().ingest.ingest(
      ctx(),
      await mockClipBuffer(ffmpeg, 2000, 'cropped'),
    );
    expect(result.framing).toMatchObject({ ok: false, reason: 'CROPPED_EDGE', edges: ['top'] });
    expect(result.framing.message).toMatch(/cortado na janela/);
  });

  it('a inspeção só sinaliza: texto inventado aparece em `inspection` e não muda o ingest', async () => {
    const flagged = { status: 'flagged', notes: ['Possível texto inventado no vídeo.'] };
    const { ingest, inspection } = service(flagged);
    const result = await ingest.ingest(ctx(), await mockClipBuffer(ffmpeg, 2000, 'ok'));
    expect(result.inspection).toEqual(flagged);
    expect(inspection.inspect).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'over_art',
        links: expect.objectContaining({ candidateId: 'c', executionId: 'e' }),
      }),
    );
  });

  it('quadro cheio: nenhuma borda reprova, e a inspeção vai com o modo full_frame', async () => {
    const full = ctx();
    (full as unknown as { document: { mode: string } }).document = spotDocFixture({
      mode: 'full_frame',
    }) as never;
    const { ingest, inspection } = service();
    const result = await ingest.ingest(full, await mockClipBuffer(ffmpeg, 2000, 'cropped'));
    expect(result.framing.ok).toBe(true);
    expect(inspection.inspect).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'full_frame' }),
    );
  });
});
