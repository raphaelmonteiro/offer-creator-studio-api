import { Type } from 'class-transformer';
import { IsInt, IsUUID, Min } from 'class-validator';

/**
 * `GET /commercials/spots/compose/character-cutout?kitId=&bibleVersion=`: os dois são obrigatórios (L-24: na query não
 * há `null`, mas "null", vazio e ausente são 400 do mesmo jeito). `bibleVersion` chega como texto e vira número.
 */
export class SpotCharacterCutoutQueryDto {
  @IsUUID() kitId: string;
  @Type(() => Number) @IsInt() @Min(1) bibleVersion: number;
}
