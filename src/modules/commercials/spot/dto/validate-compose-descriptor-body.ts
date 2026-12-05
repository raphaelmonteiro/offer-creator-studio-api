import { ValidationPipe } from '@nestjs/common';
import { GLOBAL_VALIDATION_OPTIONS } from '../../../../common/config/http-app.config';
import { SpotComposeDescriptorDto } from './spot-compose-descriptor.dto';

const pipe = new ValidationPipe(GLOBAL_VALIDATION_OPTIONS);

/**
 * O descritor que chegou num campo de texto do multipart, conferido como o pipe global confere o do `PUT` do rascunho
 * (mesmas opções: `whitelist`, `forbidNonWhitelisted`, `transform`): campo que falta, de tipo errado ou fora do formato é
 * 400 `BAD_REQUEST` com a lista de mensagens, e o que passa vira instância dos DTOs. Sem isto a rota multipart levaria o
 * JSON cru às regras de estrutura, que supõem a forma já conferida.
 */
export function validateComposeDescriptorBody(body: object): Promise<SpotComposeDescriptorDto> {
  return pipe.transform(body, { type: 'body', metatype: SpotComposeDescriptorDto });
}
