import { ConfigService } from '@nestjs/config';
import { FalQueueClient } from '../../../shared/providers/fal-queue.client';
import {
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
  TransientProviderError,
} from '../../../shared/providers/provider-errors';
import { characterImageVendor } from '../domain/mc-character-image';
import { FAL_FLARE_EDIT_MODEL, FalFlareCharacterImage } from './fal-flare-character-image';

const png = Buffer.from('png-bytes');
const submitted = {
  requestId: 'req-1',
  statusUrl: 'https://queue.fal.run/openai/gpt-image-2.5/requests/req-1/status',
  responseUrl: 'https://queue.fal.run/openai/gpt-image-2.5/requests/req-1',
};

function setup(overrides: { key?: string | null } = {}) {
  const fal = {
    submit: jest.fn().mockResolvedValue(submitted),
    status: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
    cancel: jest.fn().mockResolvedValue(true),
    resultWithMeta: jest.fn().mockResolvedValue({
      body: { images: [{ url: 'https://v3.fal.media/files/a/out.png' }] },
      billableUnits: 0.0448,
    }),
  };
  const config = { get: jest.fn(() => (overrides.key === null ? undefined : 'fal-key')) };
  const provider = new FalFlareCharacterImage(
    fal as unknown as FalQueueClient,
    config as unknown as ConfigService,
  );
  return { provider, fal };
}

describe('FalFlareCharacterImage', () => {
  let fetchSpy: jest.SpyInstance;
  beforeEach(() => {
    fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: () =>
        Promise.resolve(png.buffer.slice(png.byteOffset, png.byteOffset + png.length)),
    } as unknown as Response);
  });
  afterEach(() => fetchSpy.mockRestore());

  it('envia o endpoint e o corpo do bake-off: data URI, image_size mapeado, quality high, 1 imagem png', async () => {
    const { provider, fal } = setup();
    const out = await provider.generateImageWithModel({
      prompt: 'p',
      referenceImages: [Buffer.from('ref')],
      aspectRatio: '3:4',
    });
    expect(fal.submit).toHaveBeenCalledWith(FAL_FLARE_EDIT_MODEL, {
      prompt: 'p',
      image_urls: [`data:image/png;base64,${Buffer.from('ref').toString('base64')}`],
      image_size: 'portrait_4_3',
      quality: 'high',
      num_images: 1,
      output_format: 'png',
    });
    expect(out).toMatchObject({
      model: FAL_FLARE_EDIT_MODEL,
      billableUnits: 0.0448,
      requestId: 'req-1',
      callUsage: { inputTokens: 0, outputTokens: 0, images: 1 },
    });
    expect(out.image.toString()).toBe('png-bytes');
  });

  it('quadrado vira square_hd', async () => {
    const { provider, fal } = setup();
    await provider.generateImageWithModel({
      prompt: 'p',
      referenceImages: [Buffer.from('r')],
      aspectRatio: '1:1',
    });
    expect(fal.submit.mock.calls[0][1]).toMatchObject({ image_size: 'square_hd' });
  });

  it('sem FAL_API_KEY: erro terminal de autenticação, nada enviado', async () => {
    const { provider, fal } = setup({ key: null });
    await expect(
      provider.generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] }),
    ).rejects.toMatchObject({ code: 'provider_auth' });
    expect(fal.submit).not.toHaveBeenCalled();
  });

  it('fal sem saldo: o erro quota segue sem nova tentativa paga', async () => {
    const { provider, fal } = setup();
    fal.submit.mockRejectedValue(
      new TerminalProviderError('exhausted balance', PROVIDER_QUOTA_CODE),
    );
    await expect(
      provider.generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] }),
    ).rejects.toMatchObject({ code: 'quota' });
    expect(fal.submit).toHaveBeenCalledTimes(1);
  });

  it('resposta sem images[0].url é terminal (invalid_provider_output)', async () => {
    const { provider, fal } = setup();
    fal.resultWithMeta.mockResolvedValue({ body: { images: [] }, billableUnits: null });
    await expect(
      provider.generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] }),
    ).rejects.toMatchObject({ code: 'invalid_provider_output' });
  });

  it('URL de download fora da allowlist do fal é recusada sem baixar', async () => {
    const { provider, fal } = setup();
    fal.resultWithMeta.mockResolvedValue({
      body: { images: [{ url: 'https://evil.com/x.png' }] },
      billableUnits: 1,
    });
    await expect(
      provider.generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] }),
    ).rejects.toMatchObject({ code: 'invalid_provider_output' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('5xx no status depois do submit pago: terminal provider_response_lost com o pedido, sem novo submit (R10)', async () => {
    const { provider, fal } = setup();
    fal.status.mockRejectedValue(new TransientProviderError('HTTP 503'));
    const err = await provider
      .generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] })
      .catch((e) => e);
    expect(err).toBeInstanceOf(TerminalProviderError);
    expect(err).toMatchObject({ code: 'provider_response_lost' });
    expect(err.message).toContain('req-1');
    expect(fal.submit).toHaveBeenCalledTimes(1);
  });

  it('falha de rede no download da imagem pronta: terminal provider_response_lost (R10)', async () => {
    const { provider } = setup();
    fetchSpy.mockRejectedValue(new Error('ECONNRESET'));
    await expect(
      provider.generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] }),
    ).rejects.toMatchObject({ code: 'provider_response_lost' });
  });

  it('edição sem referência é recusada antes de gastar', async () => {
    const { provider, fal } = setup();
    await expect(provider.generateImageWithModel({ prompt: 'p' })).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(fal.submit).not.toHaveBeenCalled();
  });

  it('poll que não conclui no prazo: terminal provider_timeout, cancela o job e não reenvia', async () => {
    jest.useFakeTimers();
    try {
      const { provider, fal } = setup();
      fal.status.mockResolvedValue({ status: 'IN_PROGRESS' });
      const pending = provider
        .generateImageWithModel({ prompt: 'p', referenceImages: [Buffer.from('r')] })
        .catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(310_000);
      expect(await pending).toMatchObject({ code: 'provider_timeout' });
      expect(fal.cancel).toHaveBeenCalledWith(submitted.responseUrl);
      expect(fal.submit).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('characterImageVendor', () => {
  it('vazio segue MC_KIT_PROVIDER; MC_KIT_IMAGE_PROVIDER manda; padrão mock', () => {
    expect(characterImageVendor({})).toBe('mock');
    expect(characterImageVendor({ MC_KIT_PROVIDER: 'gemini' })).toBe('gemini');
    expect(characterImageVendor({ MC_KIT_PROVIDER: 'gemini', MC_KIT_IMAGE_PROVIDER: 'fal' })).toBe(
      'fal',
    );
    expect(characterImageVendor({ MC_KIT_PROVIDER: 'mock', MC_KIT_IMAGE_PROVIDER: 'FAL' })).toBe(
      'fal',
    );
  });
  it('valor desconhecido é erro legível', () => {
    expect(() => characterImageVendor({ MC_KIT_IMAGE_PROVIDER: 'dalle' })).toThrow(
      /MC_KIT_IMAGE_PROVIDER/,
    );
  });
});
