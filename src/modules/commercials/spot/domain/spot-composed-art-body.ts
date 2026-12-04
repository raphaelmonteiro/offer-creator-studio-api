import { BadRequestException } from '@nestjs/common';
import type { SpotComposeDescriptorDto } from '../dto/spot-compose-descriptor.dto';
import type { SpotComposeVideoFiles } from './spot-compose-video-body';

/** O pedido da arte recapturada, depois da forma conferida: a estrutura do descritor ainda não foi conferida. */
export interface SpotComposedArtRequest {
  art: Buffer;
  foreground: Buffer | null;
  /** O objeto JSON como chegou: a estrutura é conferida por `parseComposeDocument`, que devolve o descritor normalizado. */
  descriptor: SpotComposeDescriptorDto;
}

/** `descriptor` chega como texto no multipart: só um objeto JSON vale (`null`, lista, número, texto e vazio não). */
function descriptorOf(value: unknown): SpotComposeDescriptorDto | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    const isObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    return isObject ? (parsed as SpotComposeDescriptorDto) : null;
  } catch {
    return null;
  }
}

/**
 * A forma do corpo multipart da rota da arte recapturada (400, sem tocar o banco): o arquivo `art`, o `foreground`
 * opcional e o `descriptor` como texto JSON de um objeto. O pipe global não confere este corpo (a rota usa
 * `@SkipValidation()` e o pipe deixa passar o corpo `{}`), então a conferência é esta e vale para o corpo ausente e para
 * o `null` de cada campo. A estrutura do descritor é conferida depois, por `parseComposeDocument`.
 */
export function parseComposedArtRequest(
  body: unknown,
  files: SpotComposeVideoFiles | undefined,
): SpotComposedArtRequest {
  const fields = (body ?? {}) as Record<string, unknown>;
  const art = files?.art?.[0]?.buffer ?? null;
  const descriptor = descriptorOf(fields.descriptor);
  const problems = [
    ...(art ? [] : ['art must be a PNG file']),
    ...(descriptor ? [] : ['descriptor must be a JSON object']),
  ];
  if (problems.length > 0) throw new BadRequestException(problems);
  return { art, foreground: files?.foreground?.[0]?.buffer ?? null, descriptor };
}
