import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsUUID, ValidateNested } from 'class-validator';
import { SPOT_COMPOSE_BLOCK_TYPES, SpotComposeBlockType } from '../domain/spot-compose-descriptor';
import { SpotComposeRectDto } from './spot-compose-rect.dto';

/**
 * Campos comuns dos cinco blocos. `type` é o discriminante do `@Type` de `SpotComposeDescriptorDto.blocks`: um
 * tipo desconhecido cai nesta classe base e reprova no `@IsIn` (400).
 */
export class SpotComposeBlockBaseDto {
  @IsUUID() id: string;
  @IsIn(SPOT_COMPOSE_BLOCK_TYPES) type: SpotComposeBlockType;
  @IsObject() @ValidateNested() @Type(() => SpotComposeRectDto) rect: SpotComposeRectDto;
  @IsInt() z: number;
  @IsBoolean() visible: boolean;
}
