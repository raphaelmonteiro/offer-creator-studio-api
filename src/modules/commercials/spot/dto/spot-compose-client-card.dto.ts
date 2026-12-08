import { IsISO8601, IsNotEmpty, IsObject, IsString, Matches, MaxLength } from 'class-validator';
import {
  SPOT_COMPOSE_CLIENT_CARD_HASH_PATTERN,
  SPOT_COMPOSE_CLIENT_CARD_NAME_MAX,
  SPOT_COMPOSE_CLIENT_CARD_TIME_PATTERN,
} from '../domain/spot-compose-limits';

/**
 * A cópia do card do cliente que o estilo das ofertas guarda (change 64, `style.clientCard`). O `snapshot` (`theme` e
 * `fonts`) é opaco para o servidor: só precisa ser um objeto, e o teto de bytes é conferido na estrutura do descritor
 * (`assertClientCardSnapshot`), que devolve o 400 com o caminho.
 */
export class SpotComposeClientCardDto {
  @IsString() @IsNotEmpty() id: string;
  @IsString() @IsNotEmpty() @MaxLength(SPOT_COMPOSE_CLIENT_CARD_NAME_MAX) name: string;
  @Matches(SPOT_COMPOSE_CLIENT_CARD_HASH_PATTERN, {
    message: '$property deve ter 16 hexadecimais minúsculos.',
  })
  lookHash: string;
  /** Hora UTC da escolha, como `toISOString()` a escreve. */
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(SPOT_COMPOSE_CLIENT_CARD_TIME_PATTERN, {
    message: '$property deve ser uma hora ISO 8601 em UTC.',
  })
  capturedAt: string;
  @IsObject() snapshot: Record<string, unknown>;
}
