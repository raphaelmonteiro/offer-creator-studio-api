import { ConfigService } from '@nestjs/config';
import { TerminalProviderError, TransientProviderError } from './provider-errors';
import { ElevenLabsSttProvider } from './elevenlabs-stt.provider';

const provider = (key: string | undefined = 'chave-falsa') =>
  new ElevenLabsSttProvider({ get: () => key } as unknown as ConfigService);

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  json: async () => body,
});
const error = (status: number, body: string) => ({
  ok: false,
  status,
  headers: new Headers(),
  text: async () => body,
  json: async () => JSON.parse(body),
});

describe('ElevenLabsSttProvider', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('POST /speech-to-text multipart com modelo, língua, granularidade por palavra e a chave do TTS', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      ok({
        text: 'olá mundo',
        words: [
          { text: 'olá', start: 0.1, end: 0.4, type: 'word' },
          { text: ' ', start: 0.4, end: 0.5, type: 'spacing' },
          { text: 'mundo', start: 0.5, end: 0.9, type: 'word' },
        ],
        audio_duration_secs: 1.2,
      }),
    );
    global.fetch = fetchMock as never;
    const result = await provider().transcribe({ audio: Buffer.from('mp3'), modelId: 'scribe_v2' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    expect(init.method).toBe('POST');
    expect(init.headers['xi-api-key']).toBe('chave-falsa');
    const form = init.body as FormData;
    expect(form.get('model_id')).toBe('scribe_v2');
    expect(form.get('language_code')).toBe('por');
    expect(form.get('timestamps_granularity')).toBe('word');
    expect(form.get('tag_audio_events')).toBe('false');
    expect(form.get('file')).toBeInstanceOf(Blob);
    expect(result).toMatchObject({ text: 'olá mundo', durationS: 1.2 });
    expect(result.words).toHaveLength(3);
    expect(result.words[0]).toEqual({ text: 'olá', start: 0.1, end: 0.4, type: 'word' });
  });

  it('sem chave: provider_auth, sem chamada de rede', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as never;
    await expect(
      provider('').transcribe({ audio: Buffer.from('x'), modelId: 'scribe_v2' }),
    ).rejects.toMatchObject({ code: 'provider_auth' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('401 vira provider_auth e 402 (saldo) vira quota, sem repetir', async () => {
    for (const [status, body, code] of [
      [401, '{"detail":{"status":"invalid_api_key"}}', 'provider_auth'],
      [402, '{"detail":{"status":"quota_exceeded"}}', 'quota'],
    ] as const) {
      const fetchMock = jest.fn().mockResolvedValue(error(status, body));
      global.fetch = fetchMock as never;
      const err = await provider()
        .transcribe({ audio: Buffer.from('x'), modelId: 'scribe_v2' })
        .catch((e) => e);
      expect(err).toBeInstanceOf(TerminalProviderError);
      expect(err.code).toBe(code);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('503 repete até o fim das tentativas e sobe como transitório', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn();
      return 0 as never;
    }) as never);
    const fetchMock = jest.fn().mockResolvedValue(error(503, '{"detail":"down"}'));
    global.fetch = fetchMock as never;
    await expect(
      provider().transcribe({ audio: Buffer.from('x'), modelId: 'scribe_v2' }),
    ).rejects.toBeInstanceOf(TransientProviderError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('resposta sem palavras: invalid_provider_output', async () => {
    global.fetch = jest.fn().mockResolvedValue(ok({ text: 'x' })) as never;
    await expect(
      provider().transcribe({ audio: Buffer.from('x'), modelId: 'scribe_v2' }),
    ).rejects.toMatchObject({ code: 'invalid_provider_output' });
  });
});
