import { BadRequestException } from '@nestjs/common';

/** O que o interceptor de arquivos entrega: um arquivo por campo (`maxCount: 1`), ou nada sem corpo multipart. */
export interface SpotComposeVideoFiles {
  art?: Array<{ buffer: Buffer }>;
  foreground?: Array<{ buffer: Buffer }>;
}

/** O pedido de criação do vídeo, depois da forma conferida. */
export interface SpotComposeVideoRequest {
  art: Buffer;
  foreground: Buffer | null;
  expectedRevision: number;
  /** Em minúsculas, como o `composeDescriptorHash` devolve. */
  descriptorHash: string;
}

const HASH = /^[0-9a-f]{64}$/i;
const WHOLE_NUMBER = /^\d{1,9}$/;

/** `expectedRevision` chega como texto no multipart: só inteiro positivo vale (`null`, vazio, "1.5" e "0" não). */
function revisionOf(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !WHOLE_NUMBER.test(text.trim())) return null;
  const revision = Number(text.trim());
  return revision >= 1 ? revision : null;
}

/**
 * A forma do corpo multipart da criação do vídeo (400, sem tocar o banco): o arquivo `art`, o `foreground` opcional,
 * `expectedRevision` inteiro a partir de 1 e `descriptorHash` com 64 hexadecimais. O pipe global não confere este
 * corpo (a rota usa `@SkipValidation()` e o pipe deixa passar o corpo `{}`), então a conferência é esta e vale para
 * o corpo ausente e para o `null` de cada campo. Devolve todos os defeitos de uma vez.
 */
export function parseComposeVideoRequest(
  body: unknown,
  files: SpotComposeVideoFiles | undefined,
): SpotComposeVideoRequest {
  const fields = (body ?? {}) as Record<string, unknown>;
  const art = files?.art?.[0]?.buffer ?? null;
  const expectedRevision = revisionOf(fields.expectedRevision);
  const hash = typeof fields.descriptorHash === 'string' ? fields.descriptorHash.trim() : '';
  const problems = [
    ...(art ? [] : ['art must be a PNG file']),
    ...(expectedRevision ? [] : ['expectedRevision must be an integer number >= 1']),
    ...(HASH.test(hash) ? [] : ['descriptorHash must be 64 hexadecimal characters']),
  ];
  if (problems.length > 0) throw new BadRequestException(problems);
  return {
    art,
    foreground: files?.foreground?.[0]?.buffer ?? null,
    expectedRevision,
    descriptorHash: hash.toLowerCase(),
  };
}
