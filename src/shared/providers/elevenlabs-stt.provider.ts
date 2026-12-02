import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpProviderBase } from './http-provider.base';
import { PROVIDER_AUTH_CODE, TerminalProviderError, withRetry } from './provider-errors';

/** Palavra transcrita com a janela de tempo (segundos, relativos ao início do áudio). */
export interface SttWord {
  text: string;
  start: number | null;
  end: number | null;
  type: 'word' | 'spacing' | 'audio_event';
}

export interface SttResult {
  text: string;
  words: SttWord[];
  /** Duração do áudio informada pelo fornecedor (cobrança); null quando ausente. */
  durationS: number | null;
}

/** Prazo de UMA transcrição (áudio de até 30 s responde em poucos segundos). */
export const ELEVENLABS_STT_TIMEOUT_MS = 60_000;

/**
 * ElevenLabs Speech-to-Text (Scribe v2; change spot-ator-unico, P-49, 1.11): `POST
 * /v1/speech-to-text`, multipart (`file`, `model_id`, `language_code`, `timestamps_granularity=word`,
 * `tag_audio_events=false`), mesma `ELEVENLABS_API_KEY` do TTS. Campos e id `scribe_v2` conferidos no
 * OpenAPI público da ElevenLabs (leitura gratuita, 31/10/2026). Transcrever é idempotente e barato:
 * falha de rede/5xx/429 repete (classificação única); 401/402 saem como `provider_auth`/`quota`.
 */
@Injectable()
export class ElevenLabsSttProvider extends HttpProviderBase {
  protected readonly logger = new Logger(ElevenLabsSttProvider.name);
  private readonly baseUrl = 'https://api.elevenlabs.io/v1';

  constructor(private readonly config: ConfigService) {
    super();
  }

  async transcribe(params: {
    audio: Buffer;
    modelId: string;
    languageCode?: string;
    filename?: string;
  }): Promise<SttResult> {
    const key = this.config.get<string>('ELEVENLABS_API_KEY')?.trim();
    if (!key) {
      throw new TerminalProviderError('ELEVENLABS_API_KEY não configurada', PROVIDER_AUTH_CODE);
    }
    const body = await withRetry(
      () => this.request<SttResponse>(`${this.baseUrl}/speech-to-text`, this.init(key, params)),
      {
        onRetry: (err, next, delayMs) =>
          this.logger.warn(
            `ElevenLabs STT: ${err.message} — tentativa ${next} em ${Math.round(delayMs)} ms`,
          ),
      },
    );
    if (typeof body?.text !== 'string' || !Array.isArray(body.words)) {
      throw new TerminalProviderError(
        'Resposta do STT sem texto e palavras',
        'invalid_provider_output',
      );
    }
    return {
      text: body.text,
      words: body.words.map((w) => ({
        text: String(w.text ?? ''),
        start: typeof w.start === 'number' ? w.start : null,
        end: typeof w.end === 'number' ? w.end : null,
        type: (w.type ?? 'word') as SttWord['type'],
      })),
      durationS: typeof body.audio_duration_secs === 'number' ? body.audio_duration_secs : null,
    };
  }

  /** FormData novo a cada tentativa (o corpo de um `fetch` repetido não pode ser reaproveitado). */
  private init(
    key: string,
    params: { audio: Buffer; modelId: string; languageCode?: string; filename?: string },
  ): RequestInit & { timeoutMs: number } {
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(params.audio)], { type: 'audio/mpeg' }),
      params.filename ?? 'spot-audio.mp3',
    );
    form.append('model_id', params.modelId);
    form.append('language_code', params.languageCode ?? 'por');
    form.append('timestamps_granularity', 'word');
    form.append('tag_audio_events', 'false');
    return {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form,
      timeoutMs: ELEVENLABS_STT_TIMEOUT_MS,
    };
  }
}

interface SttResponse {
  text?: string;
  words?: Array<{ text?: string; start?: number; end?: number; type?: string }>;
  audio_duration_secs?: number;
}
