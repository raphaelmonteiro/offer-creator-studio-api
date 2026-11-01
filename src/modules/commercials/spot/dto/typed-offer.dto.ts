import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import {
  SPOT_PIECE_NAME_MAX,
  SPOT_PIECE_UNIT_MAX,
  SPOT_TYPED_PRICE_PATTERN,
} from '../domain/spot-piece-descriptor';

export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export const emptyToUndefined = ({ value }: { value: unknown }) => {
  const text = typeof value === 'string' ? value.trim() : value;
  return text === '' ? undefined : text;
};

/**
 * Item digitado (peça montada e oferta digitada do spot): foto da galeria + nome + preço + unidade.
 * Forma = 400; nome ilegível, preço zero e foto inexistente são regras (422/404) do service.
 */
export class SpotTypedItemDto {
  @ApiProperty() @IsUUID() galleryImageId: string;

  @ApiProperty({ maxLength: SPOT_PIECE_NAME_MAX })
  @Transform(trimmed)
  @IsString()
  @Length(1, SPOT_PIECE_NAME_MAX)
  name: string;

  /** Texto digitado ("24,90" ou "24.9"); normalizado para "24,90". */
  @ApiProperty({ example: '24,90' })
  @Transform(trimmed)
  @IsString()
  @Matches(SPOT_TYPED_PRICE_PATTERN)
  price: string;

  @ApiPropertyOptional({ maxLength: SPOT_PIECE_UNIT_MAX })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(SPOT_PIECE_UNIT_MAX)
  unit?: string;
}
