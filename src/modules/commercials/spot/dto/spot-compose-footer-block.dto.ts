import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsObject, ValidateNested } from 'class-validator';
import { SPOT_COMPOSE_SHAPE_MAX } from '../domain/spot-compose-limits';
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';
import { SpotComposeElementDto } from './spot-compose-element.dto';
import { SpotComposeBandDto } from './spot-compose-paint.dto';

/** Rodapé: faixa, o interruptor "usar endereço e validade na sugestão do fechamento" e os elementos. */
export class SpotComposeFooterBlockDto extends SpotComposeBlockBaseDto {
  declare type: 'footer';
  @IsObject() @ValidateNested() @Type(() => SpotComposeBandDto) band: SpotComposeBandDto;
  @IsBoolean() addressValidityInClosing: boolean;
  @IsArray()
  @ArrayMaxSize(SPOT_COMPOSE_SHAPE_MAX.elementsPerBlock)
  @ValidateNested({ each: true })
  @Type(() => SpotComposeElementDto)
  elements: SpotComposeElementDto[];
}
