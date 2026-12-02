import {
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import { MC_INGEST_MAX_BYTES } from '../../domain/mc-pipeline.config';

/** Host aceito pela allowlist: `*.dominio` (subdomínio) ou host exato; só https. Nunca por substring. */
export function isAllowedClipUrl(rawUrl: string, hosts: string[]): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return hosts.some((pattern) =>
    pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern,
  );
}

/**
 * Baixa o clipe entregue pelo fornecedor: allowlist ANTES de qualquer byte, teto de bytes
 * (`MC_INGEST_MAX_BYTES`), prazo. Rede/5xx = transitório (a reentrega baixa de novo, de graça);
 * host fora da lista ou arquivo grande demais = terminal.
 */
export async function downloadClip(
  rawUrl: string,
  hosts: string[],
  timeoutMs = 120_000,
): Promise<Buffer> {
  if (!isAllowedClipUrl(rawUrl, hosts)) {
    throw new TerminalProviderError(
      'Endereço de download do clipe fora da lista permitida',
      'invalid_provider_output',
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(rawUrl, { signal: controller.signal });
    if (!response.ok) {
      const message = `Download do clipe: HTTP ${response.status}`;
      throw response.status >= 500 || response.status === 429
        ? new TransientProviderError(message)
        : new TerminalProviderError(message, 'invalid_provider_output');
    }
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > MC_INGEST_MAX_BYTES) {
      throw new TerminalProviderError(
        'Clipe maior que o teto permitido',
        'invalid_provider_output',
      );
    }
    return data;
  } catch (err) {
    if (err instanceof TerminalProviderError || err instanceof TransientProviderError) throw err;
    throw new TransientProviderError(`Falha ao baixar o clipe: ${(err as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}
