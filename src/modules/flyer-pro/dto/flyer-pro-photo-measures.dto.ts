import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { FLYER_PRO_LIMITS } from '../domain/flyer-pro.limits';

/**
 * O pedido da medida das fotos (change 71). O pipe global pula o corpo `{}`: o controller confere a lista à mão.
 */
export class PhotoMeasuresDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: FLYER_PRO_LIMITS.photoMeasureMax,
    description: 'Fotos da Galeria; id repetido é medido uma vez e volta em cada posição pedida',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(FLYER_PRO_LIMITS.photoMeasureMax)
  @IsUUID(undefined, { each: true })
  galleryImageIds: string[];
}
