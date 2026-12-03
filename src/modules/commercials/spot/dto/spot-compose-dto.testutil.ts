import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { SpotComposeDescriptorDto } from './spot-compose-descriptor.dto';

type DtoClass = new () => object;

/** A configuração do pipe global do app (`configureHttpApp`): `whitelist`, `forbidNonWhitelisted` e `transform`. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  skipMissingProperties: false,
});

export type PipeResult<T> = { ok: true; value: T } | { ok: false; messages: string[] };

/** Passa o corpo pelo pipe de produção; o 400 devolve as mensagens (cada uma começa pelo caminho do campo). */
export async function throughPipe<T extends object>(
  Dto: DtoClass,
  body: unknown,
): Promise<PipeResult<T>> {
  try {
    const value = (await pipe.transform(body, { type: 'body', metatype: Dto })) as T;
    return { ok: true, value };
  } catch (err) {
    if (!(err instanceof BadRequestException)) throw err;
    const response = err.getResponse() as { message: string | string[] };
    return { ok: false, messages: ([] as string[]).concat(response.message) };
  }
}

/** Só as mensagens do 400 (vazio quando o corpo passa). */
export async function pipeErrors(Dto: DtoClass, body: unknown): Promise<string[]> {
  const result = await throughPipe(Dto, body);
  return 'messages' in result ? result.messages : [];
}

/** Uma cópia profunda do corpo, para o teste mudar um campo sem alterar o descritor de teste. */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** O descritor de teste como o pipe o entrega às regras: instâncias dos DTOs (o discriminante escolhe a classe do bloco). */
export function asDescriptorDto(descriptor: object): SpotComposeDescriptorDto {
  return plainToInstance(SpotComposeDescriptorDto, clone(descriptor));
}
