import { SpotEngineMock } from './spot-engine-mock';
import { input, setup } from './spot-clip-candidate.testutil';

jest.mock('./spot-clip-mock', () => ({
  mockClipBuffer: jest.fn(async () => Buffer.from('mp4')),
}));
jest.mock('./spot-clip-download', () => ({
  downloadClip: jest.fn(async () => Buffer.from('mp4-real')),
}));

const WEBM = {
  file: Buffer.from('webm-com-alfa'),
  extension: 'webm' as const,
  mimeType: 'video/webm' as const,
  measured: { widthPx: 720, heightPx: 1440, durationMs: 18_181, alpha: true },
  framing: { ok: true, bbox: null, score: 0.9 },
  inspection: { status: 'ok', notes: [] },
};

describe('SpotClipCandidateService no modo "Compor a peça" (change 61, task 1.9)', () => {
  it('clipe com alfa: o arquivo é salvo como .webm e o asset spot_clip guarda video/webm e o tamanho do arquivo', async () => {
    const { service, ctx, storage, ingestor } = setup();
    ctx.candidate.providerRequestId = 'mock-hedra_c3-1';
    (ctx as unknown as { composed: unknown }).composed = { keyColor: '#00B140', framing: 'bust' };
    ingestor.ingest.mockResolvedValue(WEBM as never);
    await expect(service.poll(ctx)).resolves.toBe('ready');
    expect(storage.saveFile).toHaveBeenCalledWith(
      'dir',
      expect.stringMatching(/\.webm$/),
      WEBM.file,
    );
  });

  it('o asset do clipe com alfa leva o tipo de arquivo do ingest, e o de hoje continua video/mp4', async () => {
    const withAlpha = setup();
    withAlpha.ctx.candidate.providerRequestId = 'mock-hedra_c3-1';
    withAlpha.ingestor.ingest.mockResolvedValue(WEBM as never);
    await withAlpha.service.poll(withAlpha.ctx);
    expect(withAlpha.assets[0]).toMatchObject({
      kind: 'spot_clip',
      mimeType: 'video/webm',
      fileSize: String(WEBM.file.length),
    });

    const current = setup();
    current.ctx.candidate.providerRequestId = 'mock-hedra_c3-1';
    await current.service.poll(current.ctx);
    expect(current.storage.saveFile).toHaveBeenCalledWith(
      'dir',
      expect.stringMatching(/\.mp4$/),
      expect.anything(),
    );
    expect(current.assets[0]).toMatchObject({ kind: 'spot_clip', mimeType: 'video/mp4' });
  });

  it('tomada vetada pelo recorte: fica ready com framing.ok false e o motivo CUTOUT_LEFTOVER', async () => {
    const { service, ctx, updates, ingestor } = setup();
    ctx.candidate.providerRequestId = 'mock-hedra_c3-1';
    const vetoed = {
      ...WEBM,
      framing: {
        ok: false,
        reason: 'CUTOUT_LEFTOVER',
        cutoutReasons: ['matte_full'],
        bbox: null,
        score: 0.9,
      },
    };
    ingestor.ingest.mockResolvedValue(vetoed as never);
    await expect(service.poll(ctx)).resolves.toBe('ready');
    expect(updates.find((u) => u.status === 'ready')).toMatchObject({
      framing: { ok: false, reason: 'CUTOUT_LEFTOVER', cutoutReasons: ['matte_full'] },
    });
  });

  it('motor sem crédito no modo novo: o tratamento é o de hoje (linha refused, quota, sem ingest)', async () => {
    const { service, ctx, settles, ingestor } = setup();
    (ctx as unknown as { composed: unknown }).composed = { keyColor: '#00B140', framing: 'bust' };
    ctx.provider = new SpotEngineMock('hedra_c3', 'quota');
    await expect(service.submit(ctx, input)).rejects.toMatchObject({ code: 'quota' });
    expect(settles[0].settle).toMatchObject({ result: 'refused' });
    expect(ingestor.ingest).not.toHaveBeenCalled();
  });
});
