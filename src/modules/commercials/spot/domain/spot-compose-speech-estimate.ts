import { composedSpeechLines } from './spot-compose-speech';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { estimateScriptMs } from './spot-quote';

/**
 * A duração estimada da fala da peça composta, em segundos com uma casa (D-4 (a), D-8): o estimador da cotação
 * (`estimateScriptMs`: 15 caracteres por segundo e o intervalo entre falas) com uma edição nova por fala. 0 sem fala.
 * Pura, sem TTS nem provedor: a duração medida do áudio só existe depois, na preparação do roteiro (62).
 */
export function estimateComposedSpeechS(descriptor: SpotComposeDescriptor): number {
  const edits = composedSpeechLines(descriptor).map((line) => ({
    oldDurationMs: null,
    newText: line.text,
  }));
  const ms = estimateScriptMs({ totalMs: 0, edits });
  return Math.round(ms / 100) / 10;
}
