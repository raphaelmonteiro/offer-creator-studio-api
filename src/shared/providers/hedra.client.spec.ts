import { ConfigService } from '@nestjs/config';
import { PROVIDER_ERROR_FIXTURES } from './__fixtures__/provider-error-bodies';
import { HedraClient, HedraJobFailedError } from './hedra.client';
import { TerminalProviderError, TransientProviderError } from './provider-errors';

function res(status: number, body: unknown): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(typeof body === 'string' ? JSON.parse(body) : body),
    text: () => Promise.resolve(text),
  } as unknown as Response;
}

const env: Record<string, string> = { HEDRA_API_KEY: 'hedra-test-key' };
const config = { get: (k: string) => env[k] } as unknown as ConfigService;

describe('HedraClient (API v3, fetch mockado)', () => {
  let client: HedraClient;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    env.HEDRA_API_KEY = 'hedra-test-key';
    delete env.HEDRA_API_BASE_URL;
    client = new HedraClient(config);
    fetchSpy = jest.spyOn(global, 'fetch');
  });
  afterEach(() => fetchSpy.mockRestore());

  const headersOf = (call: number) =>
    (fetchSpy.mock.calls[call][1] as RequestInit).headers as Record<string, string>;

  it('upload: multipart em POST /files com Authorization: Key e devolve a url', async () => {
    fetchSpy.mockResolvedValue(res(200, { url: 'https://s3.example/v3-uploads/x.png' }));
    const url = await client.uploadFile({
      data: Buffer.from('png'),
      filename: 'x.png',
      mime: 'image/png',
    });
    expect(url).toBe('https://s3.example/v3-uploads/x.png');
    const [target, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(target).toBe('https://api.hedra.com/v3/files');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(headersOf(0).Authorization).toBe('Key hedra-test-key');
  });

  it('submit: corpo do esquema v3, Idempotency-Key e job_id; base por HEDRA_API_BASE_URL', async () => {
    env.HEDRA_API_BASE_URL = 'http://fake-hedra:9000/v3/';
    fetchSpy.mockResolvedValue(res(202, { job_id: 'job_1' }));
    const out = await client.submit({
      model: 'hedra-character-3',
      startImageUrl: 'https://u/img.png',
      audioUrl: 'https://u/a.mp3',
      prompt: 'A woman speaks',
      aspectRatio: '3:4',
      resolution: '720p',
      idempotencyKey: 'spot-exec-1',
    });
    expect(out).toEqual({ jobId: 'job_1' });
    const [target, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(target).toBe('http://fake-hedra:9000/v3/models/hedra-character-3');
    expect(headersOf(0)['Idempotency-Key']).toBe('spot-exec-1');
    expect(JSON.parse(String(init.body))).toEqual({
      input: {
        start_image: { source: 'url', url: 'https://u/img.png' },
        audio: { source: 'url', url: 'https://u/a.mp3' },
        prompt: 'A woman speaks',
        aspect_ratio: '3:4',
        resolution: '720p',
      },
    });
  });

  it('submit sem job_id é erro terminal invalid_provider_output', async () => {
    fetchSpy.mockResolvedValue(res(202, {}));
    await expect(
      client.submit({
        model: 'm',
        startImageUrl: 'a',
        audioUrl: 'b',
        prompt: 'p',
        aspectRatio: '1:1',
        resolution: '720p',
        idempotencyKey: 'k',
      }),
    ).rejects.toMatchObject({ code: 'invalid_provider_output' });
  });

  it('status normaliza os estados da Hedra', async () => {
    fetchSpy.mockResolvedValueOnce(res(200, { status: 'COMPLETED' }));
    fetchSpy.mockResolvedValueOnce(res(200, { status: 'processing' }));
    fetchSpy.mockResolvedValueOnce(res(200, { status: 'FAILED' }));
    expect((await client.status('j')).state).toBe('completed');
    expect((await client.status('j')).state).toBe('in_progress');
    expect((await client.status('j')).state).toBe('failed');
    expect(fetchSpy.mock.calls[0][0]).toBe('https://api.hedra.com/v3/jobs/j/status');
  });

  it('result: cost real, saída e medidas do job concluído (corpo do bake-off)', async () => {
    fetchSpy.mockResolvedValue(
      res(200, {
        status: 'COMPLETED',
        cost: 0.907143,
        currency: 'USD',
        outputs: [
          {
            status: 'COMPLETED',
            url: 'https://cdn/x.mp4',
            duration_ms: 18200,
            width: 1024,
            height: 896,
          },
        ],
        error: null,
      }),
    );
    const job = await client.result('job_1');
    expect(job.costUsd).toBe(0.907143);
    expect(job.output).toEqual({
      url: 'https://cdn/x.mp4',
      durationMs: 18200,
      width: 1024,
      height: 896,
    });
    expect(job.currency).toBe('USD');
  });

  it('result: cost em objeto ou ausente', async () => {
    const out = [{ status: 'COMPLETED', url: 'https://cdn/x.mp4' }];
    fetchSpy.mockResolvedValueOnce(
      res(200, { status: 'COMPLETED', cost: { amount: 0.5 }, outputs: out }),
    );
    fetchSpy.mockResolvedValueOnce(res(200, { status: 'COMPLETED', outputs: out }));
    expect((await client.result('j')).costUsd).toBe(0.5);
    expect((await client.result('j')).costUsd).toBeNull();
  });

  it('result: job FAILED é terminal provider_rejected e leva o cost cobrado', async () => {
    fetchSpy.mockResolvedValue(res(200, { status: 'FAILED', error: 'x', cost: 0.2, outputs: [] }));
    const err = await client.result('j').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HedraJobFailedError);
    expect(err).toBeInstanceOf(TerminalProviderError);
    expect(err).toMatchObject({ code: 'provider_rejected', costUsd: 0.2 });
  });

  it('result: concluído sem saída utilizável também é falha terminal', async () => {
    fetchSpy.mockResolvedValue(res(200, { status: 'COMPLETED', outputs: [{ status: 'FAILED' }] }));
    await expect(client.result('j')).rejects.toBeInstanceOf(HedraJobFailedError);
  });

  it('saldo: GET /balance', async () => {
    fetchSpy.mockResolvedValue(res(200, { balance: 20.0, currency: 'USD', spent: null }));
    expect(await client.balanceUsd()).toBe(20);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://api.hedra.com/v3/balance');
  });

  it('sem HEDRA_API_KEY: provider_auth, sem chamada de rede', async () => {
    env.HEDRA_API_KEY = '';
    await expect(client.balanceUsd()).rejects.toMatchObject({ code: 'provider_auth' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  describe('classificação de erros pelas fixtures da Hedra (8.5)', () => {
    const fixtures = PROVIDER_ERROR_FIXTURES.filter((f) => f.provider === 'hedra');
    it('há fixtures da Hedra', () => expect(fixtures.length).toBeGreaterThanOrEqual(5));
    it.each(fixtures.map((f) => [f.name, f] as const))('%s', async (_n, fixture) => {
      fetchSpy.mockResolvedValue(res(fixture.status, fixture.body));
      const err = await client.balanceUsd().catch((e: unknown) => e);
      if (fixture.expected === 'transient') {
        expect(err).toBeInstanceOf(TransientProviderError);
      } else {
        expect(err).toBeInstanceOf(TerminalProviderError);
        expect((err as TerminalProviderError).code).toBe(fixture.expected);
      }
    });
  });
});
