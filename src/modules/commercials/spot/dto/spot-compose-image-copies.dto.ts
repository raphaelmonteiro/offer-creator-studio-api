import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  ValidateNested,
} from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';
import { SpotComposePlacedCopyDto } from './spot-compose-placed-copy.dto';
import { PlacedCopiesInOrder } from './spot-compose-placed-copies-in-order.validator';

/** As contagens de cópias da foto do card: uma cópia só é o campo ausente, nunca `{ count: 1 }`. */
export const SPOT_COMPOSE_IMAGE_COPY_COUNTS = [2, 3, 4, 5, 6] as const;

/** A maior contagem, e por isso o tamanho máximo de `placed`: no máximo uma entrada por cópia. */
const SPOT_COMPOSE_IMAGE_COPY_MAX = 6;

/**
 * Cópias da foto do card ("pague 2 leve 3"): `count` de 2 a 6, `stacked: true` quando ficam empilhadas em vez de lado
 * a lado e `placed` com as que o operador soltou do arranjo. O DTO só aceita a forma canônica: o 1, o `false`, o `null`
 * e a lista vazia são 400, e quem volta a uma cópia tira o campo.
 */
export class SpotComposeImageCopiesDto {
  @IsInt() @IsIn(SPOT_COMPOSE_IMAGE_COPY_COUNTS) count: 2 | 3 | 4 | 5 | 6;
  @ValidateIfDefined() @Equals(true) stacked?: true;

  @ValidateIfDefined()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(SPOT_COMPOSE_IMAGE_COPY_MAX)
  @PlacedCopiesInOrder()
  @ValidateNested({ each: true })
  @Type(() => SpotComposePlacedCopyDto)
  placed?: SpotComposePlacedCopyDto[];
}
