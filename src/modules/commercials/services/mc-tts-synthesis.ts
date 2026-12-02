import { Logger } from '@nestjs/common';
import {
  ELEVENLABS_AMBIGUOUS_CODES,
  ElevenLabsCharacterAlignment,
  ElevenLabsProvider,
} from '../../../shared/providers/elevenlabs.provider';
import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
} from '../../../shared/providers/provider-errors';
import { elevenLabsVoiceSettings, McVoiceDelivery } from '../domain/mc-voice-delivery';

/**
 * Cadeia de modelos do TTS do módulo (plano §5.3). multilingual_v2 PRIMEIRO:
 * medido em 17/09 que o eleven_v3 IGNORA `speed`/`style` (0,7× → 3,6 s e
 * 1,2× → 4,4 s na mesma frase; no v2: 4,9 s → 2,6 s). Como a velocidade e a
 * expressividade são escolhidas pelo usuário no kit, o modelo que as obedece
 * tem de ser o principal; o v3 fica de resgate.
 */
export const MC_TTS_PRIMARY_MODEL = 'eleven_multilingual_v2';
export const MC_TTS_FALLBACK_MODEL = 'eleven_v3';

export interface McTtsRequest {
  text: string;
  voiceId: string;
  delivery: McVoiceDelivery;
  /** Falas vizinhas (prosódia, D7); nunca são faladas. */
  context?: { previousText: string | null; nextText: string | null };
}

const logger = new Logger('McTtsSynthesis');

/**
 * multilingual_v2 → terminal? tenta eleven_v3 (transiente já re-tentou no provider). Os dois usam
 * o endpoint `with-timestamps`: mesmo custo e o alinhamento por caractere sai de graça. Resposta
 * perdida/timeout NÃO cai para o outro modelo (a geração pode ter sido cobrada), nem sem cota ou
 * com chave inválida (o outro modelo falharia igual). Compartilhado pelo TTS do projeto e do spot.
 */
export async function synthesizeWithModelFallback(
  elevenLabs: ElevenLabsProvider,
  request: McTtsRequest,
): Promise<{
  audio: Buffer;
  alignment: ElevenLabsCharacterAlignment | null;
  modelId: string;
}> {
  const call = async (modelId: string) => ({
    ...(await elevenLabs.synthesizeWithTimestamps({
      text: request.text,
      voiceId: request.voiceId,
      modelId,
      settings: elevenLabsVoiceSettings(request.delivery, modelId),
      previousText: request.context?.previousText ?? null,
      nextText: request.context?.nextText ?? null,
    })),
    modelId,
  });
  try {
    return await call(MC_TTS_PRIMARY_MODEL);
  } catch (err) {
    if (!(err instanceof TerminalProviderError)) throw err;
    if ((ELEVENLABS_AMBIGUOUS_CODES as readonly string[]).includes(err.code)) throw err;
    if (err.code === PROVIDER_QUOTA_CODE || err.code === PROVIDER_AUTH_CODE) throw err;
    logger.warn(`TTS ${MC_TTS_PRIMARY_MODEL} falhou (${err.message}) — fallback.`);
    return call(MC_TTS_FALLBACK_MODEL);
  }
}
