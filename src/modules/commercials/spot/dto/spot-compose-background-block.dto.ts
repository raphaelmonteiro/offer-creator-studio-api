import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsObject,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { SPOT_COMPOSE_SHAPE_MAX, SPOT_COMPOSE_TEXT_MAX } from '../domain/spot-compose-limits';
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';
import { SpotComposeFillDto } from './spot-compose-paint.dto';

/** Descrição do fundo gerado e os ids dos fundos gerados da peça (o limite por peça é regra, 422). */
export class SpotComposeBackgroundAiDto {
  @IsString() @MaxLength(SPOT_COMPOSE_TEXT_MAX.aiPrompt) prompt: string;
  @IsArray()
  @ArrayMaxSize(SPOT_COMPOSE_SHAPE_MAX.generatedIds)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  generatedIds: string[];
}

/** Fundo: a peça inteira, no menor `z`, sempre visível (as três últimas são checagem de estrutura, 400). */
export class SpotComposeBackgroundBlockDto extends SpotComposeBlockBaseDto {
  declare type: 'background';
  @IsObject() @ValidateNested() @Type(() => SpotComposeFillDto) fill: SpotComposeFillDto;
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeBackgroundAiDto)
  ai: SpotComposeBackgroundAiDto;
}
