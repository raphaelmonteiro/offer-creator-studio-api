import { Type } from 'class-transformer';
import {
  Allow,
  IsBoolean,
  IsIn,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';
import {
  SPOT_COMPOSE_ELEMENT_KINDS,
  SpotComposeElementKind,
} from '../domain/spot-compose-descriptor';
import {
  SPOT_COMPOSE_HEX_PATTERN,
  SPOT_COMPOSE_TEXT_MAX,
  SPOT_COMPOSE_TEXT_SIZES,
  SpotComposeTextSize,
} from '../domain/spot-compose-limits';
import { SpotComposeRectDto } from './spot-compose-rect.dto';

/**
 * Elemento do topo ou do rodapé. O DTO só confere a forma de cada campo; o que depende do `kind` (o logo não tem texto
 * nem `align`, o limite de texto de cada tipo, quantos de cada tipo) é checagem de estrutura, 400
 * `SPOT_COMPOSE_DOCUMENT_INVALID` com `details.path`. O texto de uma linha só (sem quebra de linha nem controle) também é da
 * estrutura, e não do DTO: o pipe não dá `code` nem `details.path`. `align` fica sem validador aqui de propósito: `null`, valor
 * desconhecido e `align` no logo respondem esse código (D-26), e `@IsOptional()` deixaria o `null` passar (L-24).
 */
export class SpotComposeElementDto {
  @IsUUID() id: string;
  @IsIn(SPOT_COMPOSE_ELEMENT_KINDS) kind: SpotComposeElementKind;
  @IsObject() @ValidateNested() @Type(() => SpotComposeRectDto) rect: SpotComposeRectDto;
  @IsBoolean() visible: boolean;

  @ValidateIfDefined()
  @IsString()
  @MaxLength(SPOT_COMPOSE_TEXT_MAX.address)
  text?: string;

  @ValidateIfDefined()
  @Matches(SPOT_COMPOSE_HEX_PATTERN, { message: 'color deve ser uma cor #RRGGBB.' })
  color?: string;

  @ValidateIfDefined() @IsIn(SPOT_COMPOSE_TEXT_SIZES) size?: SpotComposeTextSize;

  @ValidateIfDefined() @IsUUID() imageId?: string;

  @Allow() align?: unknown;
}
