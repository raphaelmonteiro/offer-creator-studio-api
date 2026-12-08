import { Equals, IsIn, IsInt } from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';

/** As contagens de cópias da foto do card: uma cópia só é o campo ausente, nunca `{ count: 1 }`. */
export const SPOT_COMPOSE_IMAGE_COPY_COUNTS = [2, 3] as const;

/**
 * Cópias da foto do card ("pague 2 leve 3"): `count` 2 ou 3 e `stacked: true` quando ficam empilhadas em vez de lado
 * a lado. O DTO só aceita a forma canônica: o 1, o `false` e o `null` são 400, e quem volta a uma cópia tira o campo.
 */
export class SpotComposeImageCopiesDto {
  @IsInt() @IsIn(SPOT_COMPOSE_IMAGE_COPY_COUNTS) count: 2 | 3;
  @ValidateIfDefined() @Equals(true) stacked?: true;
}
