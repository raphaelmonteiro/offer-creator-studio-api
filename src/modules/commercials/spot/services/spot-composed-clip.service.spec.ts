import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import type { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import { FfmpegTimeoutError } from '../../../../shared/ffmpeg/ffmpeg-timeout.error';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import type { McCutoutQualityService } from '../../services/mc-cutout-quality.service';
import { SpotComposedClipService } from './spot-composed-clip.service';

describe('SpotComposedClipService (matte e conferência do clipe do modo novo)', () => {
  let dir: string;
  const run = jest.fn();
  const verifyClips = jest.fn();
  const service = new SpotComposedClipService(
    { run } as unknown as FfmpegRunner,
    { verifyClips } as unknown as McCutoutQualityService,
  );

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-composed-clip-'));
    run.mockReset().mockImplementation(async (args: string[]) => {
      await fs.writeFile(args[args.length - 1], 'webm-com-alfa');
    });
    verifyClips.mockReset();
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  const matte = () =>
    service.matte({
      dir,
      conformed: path.join(dir, 'conformed.mp4'),
      keyColor: '#0047BB',
      durationMs: 2000,
      sceneId: 'cand-1',
    });

  it('roda a cadeia de cor-chave sobre o clipe conformado e devolve o arquivo com alfa', async () => {
    verifyClips.mockResolvedValue({ passed: true, scenes: [{ reasons: [] }] });
    const result = await matte();
    const [args, options] = run.mock.calls[0];
    expect(args[args.indexOf('-i') + 1]).toBe(path.join(dir, 'conformed.mp4'));
    expect(args[args.indexOf('-filter_complex') + 1]).toContain('chromakey=color=0x0047BB');
    expect(args[args.length - 1]).toBe(path.join(dir, 'matte.webm'));
    expect(options).toEqual({ durationMs: 2000, timeoutMs: 1_200_000 });
    expect(result.file.toString()).toBe('webm-com-alfa');
    expect(result.verdict).toEqual({ passed: true, reasons: [] });
  });

  it('a conferência de 8 quadros mede o clipe de entrada (a mesma cadeia), com a chave e a pasta', async () => {
    verifyClips.mockResolvedValue({ passed: true, scenes: [{ reasons: [] }] });
    await matte();
    expect(verifyClips).toHaveBeenCalledWith({
      clips: [
        { sceneId: 'cand-1', idx: 0, path: path.join(dir, 'conformed.mp4'), durationMs: 2000 },
      ],
      keyColor: '#0047BB',
      tempDir: dir,
    });
  });

  it('recorte reprovado: o veredito traz os motivos, e o arquivo continua gravado', async () => {
    verifyClips.mockResolvedValue({
      passed: false,
      scenes: [{ reasons: ['background_not_key', 'edge_fringe'] }],
    });
    const result = await matte();
    expect(result.verdict).toEqual({
      passed: false,
      reasons: ['background_not_key', 'edge_fringe'],
    });
    expect(result.file.toString()).toBe('webm-com-alfa');
  });

  it('prazo estourado no matte é erro terminal: a rodada não repete o mesmo passe', async () => {
    run.mockRejectedValue(new FfmpegTimeoutError(1_200_000));
    const error = await matte().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(TerminalProviderError);
    expect(error).toMatchObject({
      code: 'compile_failed',
      message: 'Recorte do clipe: ffmpeg excedeu 1200s',
    });
  });

  it('outra falha do ffmpeg sobe como veio, e o job ainda repete', async () => {
    const crash = new Error('ffmpeg saiu com código 1');
    run.mockRejectedValue(crash);
    await expect(matte()).rejects.toBe(crash);
  });

  describe('deliver', () => {
    const measured = { durationMs: 2000 };
    const framing = { ok: true as const, bbox: { x: 0.3, y: 0.2, w: 0.3, h: 0.6 }, score: 0.9 };
    const deliver = async (composed?: { keyColor: '#00B140' | '#0047BB' }) => {
      await fs.writeFile(path.join(dir, 'conformed.mp4'), 'mp4-conformado');
      return service.deliver({
        composed,
        candidateId: 'cand-1',
        dir,
        conformed: { file: path.join(dir, 'conformed.mp4'), durationMs: 2000 },
        measured,
        framing,
      });
    };

    it('clipe limpo: o arquivo é o WebM com alfa, medido com alpha e chave, e a tomada segue elegível', async () => {
      verifyClips.mockResolvedValue({ passed: true, scenes: [{ reasons: [] }] });
      const result = await deliver({ keyColor: '#00B140' });
      expect(result).toMatchObject({ extension: 'webm', mimeType: 'video/webm', framing });
      expect(result.file.toString()).toBe('webm-com-alfa');
      expect(result.measured).toEqual({ durationMs: 2000, alpha: true, keyColor: '#00B140' });
    });

    it('resto de fundo: a tomada sai vetada com CUTOUT_LEFTOVER e os motivos da conferência', async () => {
      verifyClips.mockResolvedValue({
        passed: false,
        scenes: [{ reasons: ['background_not_key', 'key_residue'] }],
      });
      const result = await deliver({ keyColor: '#00B140' });
      expect(result.framing).toMatchObject({
        ok: false,
        reason: 'CUTOUT_LEFTOVER',
        cutoutReasons: ['background_not_key', 'key_residue'],
      });
    });

    it('modo atual (sem composed): MP4 conformado como veio, sem matte e sem conferência de recorte', async () => {
      const result = await deliver();
      expect(result).toEqual({
        file: Buffer.from('mp4-conformado'),
        extension: 'mp4',
        mimeType: 'video/mp4',
        measured,
        framing,
      });
      expect(run).not.toHaveBeenCalled();
      expect(verifyClips).not.toHaveBeenCalled();
    });
  });
});
