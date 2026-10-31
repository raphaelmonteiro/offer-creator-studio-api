import { ConfigService } from '@nestjs/config';
import { FalQueueClient } from '../../../../shared/providers/fal-queue.client';
import { HedraClient, HedraJobFailedError } from '../../../../shared/providers/hedra.client';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { SpotClipFailedError, SpotClipSubmitInput } from '../domain/spot-clip-provider';
import { SpotEngineMock, spotEngineMockScenario } from './spot-engine-mock';
import { SpotHedraAdapter } from './spot-hedra.adapter';
import { SpotOmniHumanAdapter } from './spot-omnihuman.adapter';

const file = (name: string, mime: string) => ({ data: Buffer.from(name), filename: name, mime });
const input = (over: Partial<SpotClipSubmitInput> = {}): SpotClipSubmitInput => ({
  idempotencyKey: 'spot-e1',
  uploads: { imageUrl: 'https://u/img', audioUrl: 'https://u/aud' },
  prompt: 'A woman speaks',
  aspectRatio: '3:4',
  resolution: '720p',
  seed: null,
  ...over,
});

describe('SpotHedraAdapter', () => {
  const hedra = {
    uploadFile: jest.fn(),
    submit: jest.fn(),
    status: jest.fn(),
    result: jest.fn(),
    balanceUsd: jest.fn(),
  };
  const adapter = new SpotHedraAdapter(hedra as unknown as HedraClient);
  beforeEach(() => {
    jest.resetAllMocks();
    hedra.submit.mockResolvedValue({ jobId: 'job_9' });
  });

  it('upload separado do submit: sobe imagem e áudio uma vez e devolve as URLs (R8)', async () => {
    hedra.uploadFile.mockResolvedValueOnce('https://u/img').mockResolvedValueOnce('https://u/aud');
    const uploads = await adapter.upload({
      image: file('i.png', 'image/png'),
      audio: file('a.mp3', 'audio/mpeg'),
    });
    expect(uploads).toEqual({ imageUrl: 'https://u/img', audioUrl: 'https://u/aud' });
    expect(hedra.uploadFile).toHaveBeenCalledTimes(2);
  });

  it('reentrega do submit com os mesmos uploads: corpo idêntico e mesma Idempotency-Key, sem novo upload (R8)', async () => {
    await adapter.submit(input());
    await adapter.submit(input());
    expect(hedra.uploadFile).not.toHaveBeenCalled();
    expect(hedra.submit.mock.calls[0][0]).toEqual(hedra.submit.mock.calls[1][0]);
    expect(hedra.submit.mock.calls[0][0].idempotencyKey).toBe('spot-e1');
  });

  it('submete com a chave e devolve o handle', async () => {
    expect(await adapter.submit(input())).toEqual({ requestId: 'job_9' });
    expect(hedra.submit).toHaveBeenCalledWith({
      model: 'hedra-character-3',
      startImageUrl: 'https://u/img',
      audioUrl: 'https://u/aud',
      prompt: 'A woman speaks',
      aspectRatio: '3:4',
      resolution: '720p',
      idempotencyKey: 'spot-e1',
    });
  });

  it('sem prompt/proporção/resolução recusa antes de qualquer chamada', async () => {
    await expect(adapter.submit(input({ prompt: null }))).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(hedra.submit).not.toHaveBeenCalled();
  });

  it('resultado: cost real da Hedra; job falho leva o custo no erro do adapter', async () => {
    hedra.result.mockResolvedValueOnce({
      costUsd: 0.9,
      output: { url: 'https://cdn/x.mp4', durationMs: 18200, width: 1024, height: 896 },
    });
    expect(await adapter.result({ requestId: 'j' })).toMatchObject({
      videoUrl: 'https://cdn/x.mp4',
      costUsd: 0.9,
      costSource: 'provider_reported',
      billableUnits: null,
    });
    hedra.result.mockRejectedValueOnce(new HedraJobFailedError('falhou', 0.3));
    await expect(adapter.result({ requestId: 'j' })).rejects.toEqual(
      expect.objectContaining({ costUsd: 0.3, code: 'provider_rejected' }),
    );
    hedra.result.mockRejectedValueOnce(new HedraJobFailedError('falhou', 0.3));
    const failed = await adapter.result({ requestId: 'j' }).catch((e) => e);
    // terminal na classificação única: ninguém repete uma chamada paga por engano (R9)
    expect(failed).toBeInstanceOf(SpotClipFailedError);
    expect(failed).toBeInstanceOf(TerminalProviderError);
  });

  it('não cancela (a Hedra não tem endpoint)', async () => {
    expect(await adapter.cancel()).toBe(false);
  });
});

describe('SpotOmniHumanAdapter (fal, sem resolução, atrás da flag)', () => {
  const fal = {
    uploadFile: jest.fn(),
    submit: jest.fn(),
    status: jest.fn(),
    resultWithMeta: jest.fn(),
    cancel: jest.fn(),
  };
  const config = { get: jest.fn().mockReturnValue('fal-key') } as unknown as ConfigService;
  const adapter = new SpotOmniHumanAdapter(fal as unknown as FalQueueClient, config);
  const prev = process.env.MC_SPOT_PREMIUM_ENABLED;
  beforeEach(() => {
    jest.resetAllMocks();
    (config.get as jest.Mock).mockReturnValue('fal-key');
    process.env.MC_SPOT_PREMIUM_ENABLED = 'true';
  });
  afterAll(() => {
    if (prev === undefined) delete process.env.MC_SPOT_PREMIUM_ENABLED;
    else process.env.MC_SPOT_PREMIUM_ENABLED = prev;
  });

  it('desligado por padrão: recusa antes de qualquer chamada', async () => {
    delete process.env.MC_SPOT_PREMIUM_ENABLED;
    await expect(adapter.submit(input())).rejects.toMatchObject({ code: 'spot_tier_unavailable' });
    await expect(
      adapter.upload({ image: file('i.png', 'image/png'), audio: file('a.mp3', 'audio/mpeg') }),
    ).rejects.toMatchObject({ code: 'spot_tier_unavailable' });
    expect(fal.uploadFile).not.toHaveBeenCalled();
    expect(fal.submit).not.toHaveBeenCalled();
  });

  it('corpo só com image_url, audio_url e prompt: NUNCA envia resolução, proporção ou seed', async () => {
    fal.submit.mockResolvedValue({ requestId: 'req-1' });
    const handle = await adapter.submit(
      input({
        seed: 7,
        uploads: { imageUrl: 'https://fal.media/i', audioUrl: 'https://fal.media/a' },
      }),
    );
    expect(handle).toEqual({ requestId: 'req-1' });
    expect(fal.uploadFile).not.toHaveBeenCalled(); // o upload é uma etapa própria (R8)
    expect(fal.submit).toHaveBeenCalledWith('fal-ai/bytedance/omnihuman/v2', {
      image_url: 'https://fal.media/i',
      audio_url: 'https://fal.media/a',
      prompt: 'A woman speaks',
    });
  });

  it('sem prompt não envia o campo', async () => {
    fal.submit.mockResolvedValue({ requestId: 'r' });
    await adapter.submit(input({ prompt: null }));
    const body = fal.submit.mock.calls[0][1] as Record<string, string>;
    expect(Object.keys(body).sort()).toEqual(['audio_url', 'image_url']);
  });

  it('upload: storage do fal; falha comum cai no data URI', async () => {
    fal.uploadFile
      .mockResolvedValueOnce('https://fal.media/i')
      .mockRejectedValueOnce(new Error('rede'));
    const uploads = await adapter.upload({
      image: file('i.png', 'image/png'),
      audio: file('a.mp3', 'audio/mpeg'),
    });
    expect(uploads.imageUrl).toBe('https://fal.media/i');
    expect(uploads.audioUrl.startsWith('data:audio/mpeg;base64,')).toBe(true);
  });

  it('upload recusado por saldo ou chave NÃO cai no data URI', async () => {
    fal.uploadFile.mockRejectedValue(Object.assign(new Error('x'), { code: 'quota' }));
    await expect(
      adapter.upload({ image: file('i.png', 'image/png'), audio: file('a.mp3', 'audio/mpeg') }),
    ).rejects.toMatchObject({ code: 'quota' });
    expect(fal.submit).not.toHaveBeenCalled();
  });

  it('sem FAL_API_KEY: provider_auth', async () => {
    (config.get as jest.Mock).mockReturnValue('');
    await expect(adapter.submit(input())).rejects.toMatchObject({ code: 'provider_auth' });
    await expect(
      adapter.upload({ image: file('i.png', 'image/png'), audio: file('a.mp3', 'audio/mpeg') }),
    ).rejects.toMatchObject({ code: 'provider_auth' });
  });

  it('resultado: x-fal-billable-units × tarifa, marcado como estimativa (billable_units)', async () => {
    fal.resultWithMeta.mockResolvedValue({
      body: { video: { url: 'https://v3.fal.media/x.mp4' }, duration: 19 },
      billableUnits: 18.181224,
    });
    const out = await adapter.result({ requestId: 'req-1' });
    expect(out).toMatchObject({
      videoUrl: 'https://v3.fal.media/x.mp4',
      durationMs: 19000,
      billableUnits: 18.181224,
      costSource: 'billable_units',
    });
    expect(out.costUsd).toBeCloseTo(1.909028, 5);
    expect(fal.resultWithMeta).toHaveBeenCalledWith(
      'https://queue.fal.run/fal-ai/bytedance/requests/req-1',
    );
  });

  it('resultado sem unidades vira tarifa; sem video.url é terminal', async () => {
    fal.resultWithMeta.mockResolvedValueOnce({
      body: { video: { url: 'https://x.fal.media/a.mp4' } },
      billableUnits: null,
    });
    expect(await adapter.result({ requestId: 'r' })).toMatchObject({
      costUsd: null,
      costSource: 'tariff',
    });
    fal.resultWithMeta.mockResolvedValueOnce({ body: {}, billableUnits: 1 });
    await expect(adapter.result({ requestId: 'r' })).rejects.toMatchObject({
      code: 'invalid_provider_output',
    });
  });
});

describe('SpotEngineMock (MC_SPOT_ENGINE_MOCK)', () => {
  it('valor desconhecido derruba com mensagem legível; vazio = ok', () => {
    expect(spotEngineMockScenario({})).toBe('ok');
    expect(() => spotEngineMockScenario({ MC_SPOT_ENGINE_MOCK: 'x' })).toThrow(
      /MC_SPOT_ENGINE_MOCK/,
    );
  });

  it('quota/auth/transient recusam com a classe real do erro, sem registrar chamada', async () => {
    await expect(new SpotEngineMock('hedra_c3', 'quota').submit(input())).rejects.toMatchObject({
      code: 'quota',
    });
    await expect(new SpotEngineMock('hedra_c3', 'auth').submit(input())).rejects.toMatchObject({
      code: 'provider_auth',
    });
    await expect(new SpotEngineMock('hedra_c3', 'transient').submit(input())).rejects.toThrow(
      'HTTP 503',
    );
  });

  it('fail_second aceita o 1º candidato e recusa o 2º por saldo', async () => {
    const mock = new SpotEngineMock('hedra_c3', 'fail_second');
    await expect(mock.submit(input())).resolves.toEqual({ requestId: 'mock-hedra_c3-1' });
    await expect(mock.submit(input())).rejects.toMatchObject({ code: 'quota' });
    expect(mock.submits).toHaveLength(1);
  });
});
