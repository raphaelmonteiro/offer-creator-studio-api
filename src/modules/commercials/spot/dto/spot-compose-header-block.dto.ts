import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsObject, ValidateNested } from 'class-validator';
import { SPOT_COMPOSE_SHAPE_MAX } from '../domain/spot-compose-limits';
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';
import { SpotComposeElementDto } from './spot-compose-element.dto';
import { SpotComposeBandDto } from './spot-compose-paint.dto';

/** Topo: faixa, o interruptor "usar o slogan na sugestão da abertura" e os elementos (logo, slogan, textos). */
export class SpotComposeHeaderBlockDto extends SpotComposeBlockBaseDto {
  declare type: 'header';
  @IsObject() @ValidateNested() @Type(() => SpotComposeBandDto) band: SpotComposeBandDto;
  @IsBoolean() sloganInOpening: boolean;
  @IsArray()
  @ArrayMaxSize(SPOT_COMPOSE_SHAPE_MAX.elementsPerBlock)
  @ValidateNested({ each: true })
  @Type(() => SpotComposeElementDto)
  elements: SpotComposeElementDto[];
}
