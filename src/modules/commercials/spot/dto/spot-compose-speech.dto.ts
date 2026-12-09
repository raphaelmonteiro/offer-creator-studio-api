import { Type } from 'class-transformer';
import { IsIn, IsObject, IsString, MaxLength, ValidateNested } from 'class-validator';
import {
  SPOT_COMPOSE_SPEECH_SOURCES,
  SpotComposeSpeechSource,
} from '../domain/spot-compose-descriptor';
import { SPOT_COMPOSE_TEXT_MAX } from '../domain/spot-compose-limits';

/** Abertura ou fechamento: de 0 a 450 caracteres (texto vazio vale no rascunho) e a origem do texto. */
export class SpotComposeSpeechLineDto {
  @IsString() @MaxLength(SPOT_COMPOSE_TEXT_MAX.opening) text: string;
  @IsIn(SPOT_COMPOSE_SPEECH_SOURCES) source: SpotComposeSpeechSource;
}

export class SpotComposeSpeechDto {
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeSpeechLineDto)
  opening: SpotComposeSpeechLineDto;
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeSpeechLineDto)
  closing: SpotComposeSpeechLineDto;
}
