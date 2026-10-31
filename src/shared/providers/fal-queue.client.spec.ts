import { ConfigService } from '@nestjs/config';
import {
  FAL_UPLOAD_TIMEOUT_MS,
  FalQueueClient,
  falQueueAppId,
  falRequestResponseUrl,
  falRequestStatusUrl,
} from './fal-queue.client';
import { TerminalProviderError, TransientProviderError } from './provider-errors';

/**
 * HTTP mockado via jest.spyOn(global.fetch) — o repo não usa nock (não está
 * no package.json); specs aqui são unit puros e o fetch nativo é o único
 * ponto de saída HTTP do cliente.
 */
function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

describe('FalQueueClient — cliente genérico da fila fal (plano §5.2)', () => {
  const config = { get: jest.fn().mockReturnValue('fal-test-key') } as unknown as ConfigService;
  let client: FalQueueClient;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    client = new FalQueueClient(config);
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => fetchSpy.mockRestore());

  it('submit envia Authorization: Key e devolve requestId + URLs da resposta', async () => {
    fetchSpy.mockResolvedValue(
      jsonResponse(200, {
        request_id: 'req-1',
        status_url: 'https://queue.fal.run/fal-ai/kling/requests/req-1/status',
        response_url: 'https://queue.fal.run/fal-ai/kling/requests/req-1',
      }),
    );
    const result = await client.submit('fal-ai/kling', { prompt: 'p' });

    expect(result).toEqual({
      requestId: 'req-1',
      statusUrl: 'https://queue.fal.run/fal-ai/kling/requests/req-1/status',
      responseUrl: 'https://queue.fal.run/fal-ai/kling/requests/req-1',
    });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://queue.fal.run/fal-ai/kling');
    expect((init.headers as Record<string, string>).Authorization).toBe('Key fal-test-key');
    expect(JSON.parse(String(init.body))).toEqual({ prompt: 'p' });
  });

  it('submit monta as URLs a partir do request_id quando a resposta não as traz', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(200, { request_id: 'req-2' }));
    const result = await client.submit('fal-ai/seedance', {});
    expect(result.statusUrl).toBe('https://queue.fal.run/fal-ai/seedance/requests/req-2/status');
    expect(result.responseUrl).toBe('https://queue.fal.run/fal-ai/seedance/requests/req-2');
  });

  it('URLs reconstruídas usam o app owner/alias — o subcaminho do modelo fica de fora', async () => {
    // Resposta real do fal (21/10/2026) para fal-ai/kling-video/ai-avatar/v2/pro:
    // status_url = https://queue.fal.run/fal-ai/kling-video/requests/{id}/status
    fetchSpy.mockResolvedValue(jsonResponse(200, { request_id: 'req-3' }));
    const result = await client.submit('fal-ai/kling-video/ai-avatar/v2/pro', {});
    expect(result.statusUrl).toBe('https://queue.fal.run/fal-ai/kling-video/requests/req-3/status');
    expect(result.responseUrl).toBe('https://queue.fal.run/fal-ai/kling-video/requests/req-3');
    expect(falQueueAppId('minimax/h3-max/lip-sync/image-to-video')).toBe('minimax/h3-max');
    expect(falQueueAppId('fal-ai/kling')).toBe('fal-ai/kling');
    expect(falRequestStatusUrl('fal-ai/bytedance/omnihuman/v1.5', 'r')).toBe(
      'https://queue.fal.run/fal-ai/bytedance/requests/r/status',
    );
    expect(falRequestResponseUrl('fal-ai/bytedance/omnihuman/v1.5', 'r')).toBe(
      'https://queue.fal.run/fal-ai/bytedance/requests/r',
    );
  });

  it('submit sem request_id na resposta → erro de validação terminal', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(200, {}));
    await expect(client.submit('fal-ai/kling', {})).rejects.toMatchObject({
      code: 'invalid_provider_output',
    });
  });

  it('status faz o parse dos três estados documentados', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(200, { status: 'IN_QUEUE', queue_position: 3 }));
    await expect(client.status('https://queue.fal.run/x/requests/1/status')).resolves.toEqual({
      status: 'IN_QUEUE',
      queuePosition: 3,
    });

    fetchSpy.mockResolvedValue(jsonResponse(200, { status: 'COMPLETED' }));
    await expect(client.status('https://queue.fal.run/x/requests/1/status')).resolves.toEqual({
      status: 'COMPLETED',
      queuePosition: undefined,
    });
  });

  it('status desconhecido → erro de validação terminal (nunca fica em loop de poll)', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(200, { status: 'EXPLODED' }));
    await expect(client.status('https://u')).rejects.toMatchObject({
      code: 'invalid_provider_output',
    });
  });

  it('result devolve o JSON cru; resultVideoUrl extrai video.url', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(200, { video: { url: 'https://cdn/v.mp4' } }));
    await expect(client.resultVideoUrl('https://queue.fal.run/x/requests/1')).resolves.toBe(
      'https://cdn/v.mp4',
    );
  });

  it('COMPLETED sem vídeo = erro de VALIDAÇÃO terminal, nunca retry', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(200, { detail: 'ok mas sem video' }));
    const promise = client.resultVideoUrl('https://queue.fal.run/x/requests/1');
    await expect(promise).rejects.toBeInstanceOf(TerminalProviderError);
    await promise.catch((err: TerminalProviderError) => {
      expect(err.code).toBe('invalid_provider_output');
      expect(err.message).toMatch(/video\.url/);
    });
  });

  it('classificação herdada do http-provider.base: 5xx transiente, 4xx terminal', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(500, {}));
    await expect(client.status('https://u')).rejects.toBeInstanceOf(TransientProviderError);

    fetchSpy.mockResolvedValue(jsonResponse(400, { error: 'bad input' }));
    await expect(client.status('https://u')).rejects.toBeInstanceOf(TerminalProviderError);
  });

  it('cancel pede PUT {response_url}/cancel com a chave e devolve true; falha (já concluído, rede) nunca lança', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(202, { status: 'CANCELLATION_REQUESTED' }));
    await expect(client.cancel('https://queue.fal.run/x/requests/1/')).resolves.toBe(true);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://queue.fal.run/x/requests/1/cancel');
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>).Authorization).toBe('Key fal-test-key');

    fetchSpy.mockResolvedValue(jsonResponse(400, { detail: 'already completed' }));
    await expect(client.cancel('https://queue.fal.run/x/requests/1')).resolves.toBe(false);
    fetchSpy.mockRejectedValue(new Error('rede'));
    await expect(client.cancel('https://queue.fal.run/x/requests/1')).resolves.toBe(false);
  });
  it('resultWithMeta devolve o corpo e x-fal-billable-units; cabeçalho ausente ou ilegível vira null; result() segue igual', async () => {
    const withHeader = (value: string | null) =>
      ({
        ...jsonResponse(200, { images: [{ url: 'u' }] }),
        headers: new Headers(value == null ? {} : { 'x-fal-billable-units': value }),
      }) as unknown as Response;
    fetchSpy.mockResolvedValueOnce(withHeader('0.0448'));
    await expect(client.resultWithMeta('https://queue.fal.run/x/requests/1')).resolves.toEqual({
      body: { images: [{ url: 'u' }] },
      billableUnits: 0.0448,
    });
    fetchSpy.mockResolvedValueOnce(withHeader(null));
    expect((await client.resultWithMeta('https://u')).billableUnits).toBeNull();
    fetchSpy.mockResolvedValueOnce(withHeader('abc'));
    expect((await client.resultWithMeta('https://u')).billableUnits).toBeNull();
    fetchSpy.mockResolvedValueOnce(withHeader('1'));
    await expect(client.result('https://u')).resolves.toEqual({ images: [{ url: 'u' }] });
  });

  it('FAL_QUEUE_BASE_URL troca a base do submit (fal falso da QA)', async () => {
    process.env.FAL_QUEUE_BASE_URL = 'http://fake-fal:4000/';
    try {
      fetchSpy.mockResolvedValue(jsonResponse(200, { request_id: 'r' }));
      const out = await client.submit('fal-ai/x', {});
      expect(fetchSpy.mock.calls[0][0]).toBe('http://fake-fal:4000/fal-ai/x');
      expect(out.statusUrl).toBe('http://fake-fal:4000/fal-ai/x/requests/r/status');
    } finally {
      delete process.env.FAL_QUEUE_BASE_URL;
    }
  });

  describe('uploadFile (storage do fal)', () => {
    const file = { data: Buffer.from('x'), filename: 'a.mp3', mime: 'audio/mpeg' };

    it('initiate + PUT e devolve a file_url; base por FAL_STORAGE_BASE_URL', async () => {
      process.env.FAL_STORAGE_BASE_URL = 'http://fake-fal:8000/';
      try {
        fetchSpy.mockResolvedValueOnce(
          jsonResponse(200, {
            upload_url: 'http://fake-fal:8000/put/1',
            file_url: 'https://v3.fal.media/f/1',
          }),
        );
        fetchSpy.mockResolvedValueOnce(jsonResponse(200, {}));
        expect(await client.uploadFile(file)).toBe('https://v3.fal.media/f/1');
        const [initUrl, initInit] = fetchSpy.mock.calls[0] as [string, RequestInit];
        expect(initUrl).toBe(
          'http://fake-fal:8000/storage/upload/initiate?storage_type=fal-cdn-v3',
        );
        expect(JSON.parse(String(initInit.body))).toEqual({
          content_type: 'audio/mpeg',
          file_name: 'a.mp3',
        });
        expect((fetchSpy.mock.calls[1][1] as RequestInit).method).toBe('PUT');
      } finally {
        delete process.env.FAL_STORAGE_BASE_URL;
      }
    });

    it('PUT leva AbortSignal e, se o storage pendurar, estoura o prazo como erro transitório (R14)', async () => {
      jest.useFakeTimers();
      try {
        fetchSpy.mockResolvedValueOnce(
          jsonResponse(200, { upload_url: 'https://u/put', file_url: 'https://f' }),
        );
        fetchSpy.mockImplementationOnce(
          (_url: string, init: RequestInit) =>
            new Promise((_resolve, reject) => {
              init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
            }),
        );
        const pending = client.uploadFile(file).catch((e) => e);
        await jest.advanceTimersByTimeAsync(FAL_UPLOAD_TIMEOUT_MS + 1);
        const err = await pending;
        expect(err).toBeInstanceOf(TransientProviderError);
        expect(err.message).toMatch(/excedeu 60s/);
      } finally {
        jest.useRealTimers();
      }
    });

    it('PUT recusado vira erro classificado; resposta sem URLs é terminal', async () => {
      fetchSpy.mockResolvedValueOnce(
        jsonResponse(200, { upload_url: 'https://u/put', file_url: 'https://f' }),
      );
      fetchSpy.mockResolvedValueOnce(jsonResponse(503, {}));
      await expect(client.uploadFile(file)).rejects.toBeInstanceOf(TransientProviderError);
      fetchSpy.mockResolvedValueOnce(jsonResponse(200, {}));
      await expect(client.uploadFile(file)).rejects.toMatchObject({
        code: 'invalid_provider_output',
      });
    });
  });
});
